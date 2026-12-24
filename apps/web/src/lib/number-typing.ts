type NumberField = HTMLInputElement & {
  _x_model?: { get(): unknown };
  _x_forceModelUpdate?: (value: unknown) => void;
};

/** Champ chiffré dont le texte n'est pas (encore) un nombre pour le navigateur. */
const unreadable = (e: Event): NumberField | null => {
  const el = e.target as NumberField;
  return el.type === 'number' && el.validity.badInput ? el : null;
};

/**
 * Sur un téléphone en français, « 72. » (touche point) se lit vide un instant : x-model.number
 * vidait alors le champ et « 72.5 » devenait « 5 ». Une frappe illisible ne touche plus à la
 * valeur ; en quittant le champ, il montre celle qui est gardée.
 */
export function keepNumberTyping(doc: Pick<Document, 'addEventListener'> = document): void {
  doc.addEventListener('input', (e) => void (unreadable(e) && e.stopPropagation()), true);
  doc.addEventListener('focusout', (e) => {
    const el = unreadable(e);
    el?._x_forceModelUpdate?.(el._x_model?.get());
  });
}
