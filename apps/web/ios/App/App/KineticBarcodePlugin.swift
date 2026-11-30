import UIKit
import AVFoundation
import Capacitor

/// Scan de code-barres des aliments (Nutrition), sans dépendance : AVFoundation.
/// Pont JS : src/lib/barcode-camera.ts (plugin « KineticBarcode »). Le plugin
/// @capacitor-mlkit/barcode-scanning, utilisé sur Android, n'existe pas en Swift
/// Package Manager. Enregistré par KineticViewController (AppDelegate.swift).
///
/// Méthodes :
///  - isSupported() → { supported } : un appareil photo est présent (faux dans le simulateur) ;
///  - scan() → { code } ; rejet avec le code « cancelled », « permission_denied » ou « unavailable ».
///
/// Note : iOS remonte un UPC-A comme un EAN-13 précédé d'un 0. Le code est renvoyé tel
/// quel : Open Food Facts accepte les deux écritures.
@objc(KineticBarcodePlugin)
public class KineticBarcodePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KineticBarcodePlugin"
    public let jsName = "KineticBarcode"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)
    ]

    private static func cameraAvailable() -> Bool {
        return AVCaptureDevice.default(for: .video) != nil
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        call.resolve(["supported": KineticBarcodePlugin.cameraAvailable()])
    }

    @objc func scan(_ call: CAPPluginCall) {
        guard KineticBarcodePlugin.cameraAvailable() else {
            call.reject("Appareil photo indisponible", "unavailable")
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            presentScanner(call)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async {
                    if granted {
                        self.presentScanner(call)
                    } else {
                        call.reject("Accès à l'appareil photo refusé", "permission_denied")
                    }
                }
            }
        default:
            // .denied ou .restricted (contrôle parental, profil de gestion).
            call.reject("Accès à l'appareil photo refusé", "permission_denied")
        }
    }

    private func presentScanner(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard var presenter = self.bridge?.viewController else {
                call.reject("Écran indisponible", "unavailable")
                return
            }
            while let presented = presenter.presentedViewController {
                if presented is KineticBarcodeScannerViewController {
                    call.reject("Scan déjà en cours", "unavailable")
                    return
                }
                presenter = presented
            }
            let scanner = KineticBarcodeScannerViewController { outcome in
                switch outcome {
                case .code(let code):
                    call.resolve(["code": code])
                case .cancelled:
                    call.reject("Scan annulé", "cancelled")
                case .unavailable:
                    call.reject("Appareil photo indisponible", "unavailable")
                }
            }
            presenter.present(scanner, animated: true)
        }
    }
}

/// Écran de scan plein écran : aperçu caméra, cadre de visée, « Annuler », lampe torche.
final class KineticBarcodeScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    enum Outcome {
        case code(String)
        case cancelled
        case unavailable
    }

    private let onFinish: (Outcome) -> Void
    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.lamajoker.kinetic.barcode")
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var device: AVCaptureDevice?
    private var configured = false
    private var finished = false
    private var torchOn = false
    private var torchButton: UIButton?

    init(onFinish: @escaping (Outcome) -> Void) {
        self.onFinish = onFinish
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) n'est pas utilisé")
    }

    override var prefersStatusBarHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        view.accessibilityViewIsModal = true
        configured = configureSession()
        if configured {
            let preview = AVCaptureVideoPreviewLayer(session: session)
            preview.videoGravity = .resizeAspectFill
            preview.frame = view.bounds
            view.layer.addSublayer(preview)
            previewLayer = preview
        }
        buildOverlay()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard configured else {
            finish(.unavailable)
            return
        }
        let session = self.session
        sessionQueue.async {
            if !session.isRunning {
                session.startRunning()
            }
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        stopCamera()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // Écran retiré sans passer par finish() (fermé par le système ou une autre
        // présentation) : le scan JS ne doit pas rester sans réponse.
        finish(.cancelled)
    }

    // MARK: Caméra

    private func configureSession() -> Bool {
        let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
            ?? AVCaptureDevice.default(for: .video)
        guard let camera = camera, let input = try? AVCaptureDeviceInput(device: camera) else {
            return false
        }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        if session.canSetSessionPreset(.high) {
            session.sessionPreset = .high
        }
        guard session.canAddInput(input) else { return false }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { return false }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        // Codes des produits alimentaires (UPC-A arrive comme EAN-13).
        let wanted: [AVMetadataObject.ObjectType] = [.ean13, .ean8, .upce]
        let types = wanted.filter { output.availableMetadataObjectTypes.contains($0) }
        guard !types.isEmpty else { return false }
        output.metadataObjectTypes = types
        // Mise au point continue, de près : un code-barres se scanne à 10-20 cm.
        if (try? camera.lockForConfiguration()) != nil {
            if camera.isFocusModeSupported(.continuousAutoFocus) {
                camera.focusMode = .continuousAutoFocus
            }
            if camera.isAutoFocusRangeRestrictionSupported {
                camera.autoFocusRangeRestriction = .near
            }
            camera.unlockForConfiguration()
        }
        device = camera
        return true
    }

    private func stopCamera() {
        setTorch(false)
        let session = self.session
        sessionQueue.async {
            if session.isRunning {
                session.stopRunning()
            }
        }
    }

    private func setTorch(_ on: Bool) {
        guard let device = device, device.hasTorch else { return }
        if on && !device.isTorchAvailable { return }
        guard (try? device.lockForConfiguration()) != nil else { return }
        device.torchMode = on ? .on : .off
        device.unlockForConfiguration()
        torchOn = on
        updateTorchButton()
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !finished else { return }
        for object in metadataObjects {
            guard let readable = object as? AVMetadataMachineReadableCodeObject,
                  let raw = readable.stringValue else { continue }
            let code = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if code.isEmpty { continue }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            finish(.code(code))
            return
        }
    }

    private func finish(_ outcome: Outcome) {
        guard !finished else { return }
        finished = true
        stopCamera()
        let onFinish = self.onFinish
        if presentingViewController != nil {
            dismiss(animated: true) { onFinish(outcome) }
        } else {
            onFinish(outcome)
        }
    }

    // MARK: Interface

    private func buildOverlay() {
        let frame = UIView()
        frame.translatesAutoresizingMaskIntoConstraints = false
        frame.layer.borderColor = UIColor.white.cgColor
        frame.layer.borderWidth = 3
        frame.layer.cornerRadius = 16
        frame.isUserInteractionEnabled = false
        frame.isAccessibilityElement = false
        view.addSubview(frame)

        let hint = UILabel()
        hint.translatesAutoresizingMaskIntoConstraints = false
        hint.text = configured
            ? "Place le code-barres dans le cadre"
            : "Appareil photo indisponible"
        hint.textColor = .white
        hint.font = UIFont.preferredFont(forTextStyle: .headline)
        hint.adjustsFontForContentSizeCategory = true
        hint.textAlignment = .center
        hint.numberOfLines = 0
        hint.shadowColor = UIColor(white: 0, alpha: 0.6)
        hint.shadowOffset = CGSize(width: 0, height: 1)
        view.addSubview(hint)

        let cancel = makeButton(title: "Annuler") { [weak self] in
            self?.finish(.cancelled)
        }
        view.addSubview(cancel)

        var constraints: [NSLayoutConstraint] = [
            frame.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            frame.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -40),
            frame.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.8),
            frame.heightAnchor.constraint(equalTo: frame.widthAnchor, multiplier: 0.6),
            hint.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            hint.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
            hint.bottomAnchor.constraint(equalTo: frame.topAnchor, constant: -20),
            cancel.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            cancel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24),
            cancel.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ]

        if let device = device, device.hasTorch {
            let torch = makeButton(title: "Lampe") { [weak self] in
                guard let self = self else { return }
                self.setTorch(!self.torchOn)
            }
            view.addSubview(torch)
            torchButton = torch
            constraints += [
                torch.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
                torch.bottomAnchor.constraint(equalTo: cancel.bottomAnchor),
                torch.heightAnchor.constraint(greaterThanOrEqualToConstant: 48),
                torch.leadingAnchor.constraint(greaterThanOrEqualTo: cancel.trailingAnchor, constant: 12)
            ]
            updateTorchButton()
        } else {
            constraints.append(
                cancel.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor)
            )
        }
        NSLayoutConstraint.activate(constraints)
    }

    private func makeButton(title: String, action: @escaping () -> Void) -> UIButton {
        var config = UIButton.Configuration.filled()
        config.title = title
        config.baseBackgroundColor = UIColor(white: 0, alpha: 0.6)
        config.baseForegroundColor = .white
        config.cornerStyle = .capsule
        config.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 24, bottom: 12, trailing: 24)
        let button = UIButton(configuration: config, primaryAction: UIAction { _ in action() })
        button.translatesAutoresizingMaskIntoConstraints = false
        return button
    }

    private func updateTorchButton() {
        guard let button = torchButton else { return }
        var config = button.configuration
        config?.title = torchOn ? "Éteindre la lampe" : "Lampe"
        config?.baseBackgroundColor = torchOn ? UIColor.white : UIColor(white: 0, alpha: 0.6)
        config?.baseForegroundColor = torchOn ? UIColor.black : UIColor.white
        button.configuration = config
        button.accessibilityValue = torchOn ? "allumée" : "éteinte"
    }
}
