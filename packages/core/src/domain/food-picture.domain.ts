/**
 * Quel dessin pour quel aliment (page Nutrition) : d'après son nom, la seule chose toujours
 * connue. Le journal, les aliments créés, scannés ou importés ne gardent ni identifiant ni
 * famille ; et il n'y a rien à ajouter à ce qui est déjà enregistré.
 *
 * Le premier mot connu du nom décide (« Tarte aux pommes » est une tarte), le groupe de mots le
 * plus long d'abord (« pomme de terre » avant « pomme »). Un mot vague (« steak ») ne compte
 * que si rien d'autre n'est reconnu : « Steak de thon » est un poisson.
 *
 * Règle : jamais le dessin d'un autre aliment. Dans le doute, la famille (fruits, légumes,
 * plat), sinon l'assiette.
 *
 * Les dessins : scripts/generate-food-art.mjs. Pur, sans I/O.
 */
import { foldText } from './text-search.domain.js';

/** Dessin d'un aliment que rien ne permet de reconnaître : une assiette. */
export const UNKNOWN_FOOD = 'meal';

/**
 * Mots qui désignent chaque dessin, au singulier. « ^ » : seulement en tête du nom (« Bar
 * grillé » est un poisson, « Protein bar » une barre).
 */
export const FOOD_WORDS: Readonly<Record<string, string>> = {
  // Viandes, poissons, œufs
  poultry:
    'poulet,dinde,volaille,canard,pintade,chapon,coq,caille,oie,magret,gésier,aiguillette,chicken,turkey,wings,rillettes de poulet',
  nuggets:
    'nuggets,falafel,croquette,boulette,cordon bleu,poisson pané,tenders,accra,kefta,köfte,pomme dauphine,pomme noisette,grignotte',
  meat: 'bœuf,veau,agneau,porc,mouton,lapin,gibier,sanglier,chevreuil,cerf,biche,cheval,bison,viande,entrecôte,bavette,rumsteck,rumsteak,faux filet,rosbif,onglet,tournedos,côtelette,gigot,travers,ribs,rognon,foie,abats,tripes,filet mignon,noix de veau,noix de porc,beef,pork,lamb',
  sausage: 'saucisse,merguez,chipolata,boudin,andouille,andouillette,knack,knacki,cervelas,diot',
  ham: 'jambon,jambonneau,bacon,lardon,charcuterie,bresaola,coppa,mortadelle,viande des grisons,viande séchée,prosciutto,pancetta,speck,pâté,rillettes,terrine,foie gras,ham,bon paris',
  salami: 'saucisson,salami,chorizo,rosette,pepperoni,fuet,bâton de berger,cochonou,justin bridou',
  fish: 'poisson,thon,cabillaud,sardine,maquereau,truite,colin,lieu,merlu,merlan,sole,dorade,daurade,^bar,de bar,loup,hareng,anchois,morue,lotte,raie,flétan,églefin,haddock,panga,tilapia,espadon,rouget,limande,turbot,fish,tuna,cod,rillettes de thon,terrine de poisson',
  salmon: 'saumon,gravlax,salmon,rillettes de saumon',
  shrimp: 'crevette,gambas,langoustine,langouste,homard,écrevisse,shrimp,prawn',
  shell:
    'moule,huître,saint jacques,st jacques,noix de saint jacques,noix de st jacques,pétoncle,palourde,coque,bulot,bigorneau,crabe,bâton de crabe,tourteau,calamar,calmar,encornet,poulpe,seiche,surimi,fruit de mer',
  egg: 'œuf,omelette,frittata,egg',
  tofu: 'tofu,tempeh,seitan,soja texturé,protéine de soja,steak végétal,steak végé,steak de soja,steak soja,haché végétal,végétarien,végétal',
  // Produits laitiers
  yogurt:
    'skyr,yaourt,yogourt,yoghourt,yoghurt,yogurt,fromage blanc,petit suisse,faisselle,quark,crème,activia,actimel,hipro,danone,petit filou,perly,gervita,laitière,calin,sojasun',
  fruityogurt: 'yaourt aux fruits,yaourt à la fraise,yaourt fruit,yaourt fraise,skyr fraise',
  milk: 'lait,kéfir,yaourt à boire,lassi,boisson à l avoine,boisson avoine,boisson à l amande,boisson amande,boisson au riz,boisson riz,boisson au soja,boisson soja,boisson végétale,milk,yop,lactel,candia,oatly',
  cheese:
    'fromage,emmental,gruyère,comté,cantal,gouda,cheddar,saint nectaire,morbier,mimolette,munster,tomme,cancoillotte,parmesan,raclette,edam,beaufort,abondance,leerdammer,babybel,vache qui rit,pecorino,manchego,cheese,apéricube',
  whitecheese:
    'camembert,brie,coulommiers,reblochon,chèvre,feta,mozzarella,burrata,ricotta,mascarpone,cottage,halloumi,boursin,kiri,philadelphia,st moret,saint moret,saint marcellin,fromage frais,fromage de chèvre,fromage de brebis,bûche de chèvre,cream cheese,carré frais,caprice des dieux,cœur de lion,chavroux,ail et fines herbes,ail fines herbes',
  bluecheese: 'bleu,roquefort,gorgonzola,fourme,fromage bleu',
  butter: 'beurre,margarine,ghee,butter',
  dessert: 'mousse,crème dessert,danette,liégeois,café liégeois,viennois,dessert,coupe glacée',
  custard:
    'flan,crème brûlée,crème caramel,crème renversée,crème anglaise,crème pâtissière,riz au lait,semoule au lait,panna cotta,île flottante,pudding,entremet',
  // Compléments
  shake:
    'whey,protéine,caséine,gainer,mass gainer,créatine,isolate,isolat,bcaa,collagène,shaker,pre workout,protein,boisson protéinée,maltodextrine',
  // Féculents, céréales, légumes secs
  rice: 'riz,basmati,risotto,rice',
  brownrice: 'riz complet,riz brun,riz semi complet',
  grain:
    'semoule,quinoa,boulgour,couscous,blé,orge,polenta,épeautre,petit épeautre,millet,sarrasin,paella,ebly',
  pasta:
    'pâtes,spaghetti,tagliatelle,macaroni,penne,coquillette,fusilli,ravioli,raviole,gnocchi,farfalle,linguine,tortellini,rigatoni,carbonara,bolognaise,pasta',
  noodles:
    'nouille,ramen,udon,soba,phở,pho,pad thaï,bo bun,vermicelle,vermicelle de riz,soupe de nouilles,noodle',
  dumpling: 'gyoza,dim sum,bao,wonton,ravioli vapeur,bouchée vapeur,quenelle',
  springroll: 'nem,samoussa,rouleau de printemps,rouleau impérial,spring roll',
  potato: 'pomme de terre,patate,rösti,pomme vapeur,grenaille,potato',
  sweetpotato: 'patate douce,sweet potato',
  mash: 'purée,aligot,écrasé',
  fries: 'frite,pomme frite,potatoes,fries',
  bread:
    'pain,toast,tartine,biscotte,bretzel,focaccia,ciabatta,bruschetta,crouton,wasa,bread,cracotte,krisprolls,heudebert,grilletine,american sandwich',
  darkbread:
    'pain complet,pain de mie complet,pain aux céréales,pain de seigle,pain intégral,pain noir,pain d épices',
  baguette: 'baguette,demi baguette,ficelle',
  bagel: 'bagel,pain bagel',
  cereal:
    'céréale,granola,muesli,corn flakes,cornflakes,pétale,special k,weetabix,cruesli,country crisp,frosties',
  chococereal: 'chocapic,coco pops,céréales chocolat,céréales au chocolat,lion céréales',
  oatmeal: 'avoine,porridge,flocon,flocon d avoine,son d avoine,oat,oatmeal,crème de riz',
  wheat: 'farine,fécule,maïzena,levure,germe de blé,son,son de blé,chapelure,gluten,flour',
  flatbread:
    'crêpe,galette,tortilla,pita,naan,blini,chapati,pain pita,pain naan,pâte à pizza,pâte à crêpe,pâte brisée,pâte feuilletée,pâte sablée',
  ricecake: 'galette de riz,galette de maïs,rice cake',
  pancakes: 'pancake',
  waffle: 'gaufre,gaufrette,waffle',
  beans:
    'haricot,haricot rouge,haricot blanc,haricot noir,lentille,pois chiche,pois cassé,flageolet,mogette,légumineuse,dahl,dal,bean,lentil',
  peas: 'pois,petit pois,edamame,fève,pea',
  // Fruits
  banana: 'banane,plantain,banana',
  apple: 'pomme,compote de pomme,apple',
  pear: 'poire,pear',
  orange: 'orange,clémentine,mandarine,agrume',
  lemon: 'citron,yuzu,lemon',
  lime: 'citron vert',
  grapefruit: 'pamplemousse,pomelo',
  strawberry: 'fraise,fruit rouge,strawberry',
  raspberry: 'framboise,raspberry',
  blackberry: 'mûre',
  grapes: 'raisin,grape',
  whitegrapes: 'raisin blanc',
  blueberry: 'myrtille,blueberry',
  redcurrant: 'groseille,cranberry,cranberries,canneberge,airelle,goji',
  blackcurrant: 'cassis',
  cherry: 'cerise,griotte,cherry',
  peach: 'pêche,abricot,peach,apricot',
  nectarine: 'nectarine,brugnon',
  plum: 'prune,mirabelle,quetsche,reine claude',
  mango: 'mangue,mango',
  pineapple: 'ananas,pineapple',
  melon: 'pastèque,watermelon',
  cantaloupe: 'melon',
  kiwi: 'kiwi',
  avocado: 'avocat,avocado',
  coconut: 'coco,noix de coco,lait de coco,crème de coco,eau de coco,coconut',
  date: 'datte,pruneau,raisin sec,figue sèche,figue séchée,cranberry séchée,cranberries séchées',
  driedapricot: 'abricot sec',
  fruits:
    'fruit,compote,salade de fruits,figue,papaye,grenade,goyave,litchi,kaki,maracuja,rhubarbe,pitaya,carambole,pom potes',
  // Légumes
  broccoli: 'brocoli,broccoli',
  cauliflower: 'chou fleur,romanesco',
  carrot: 'carotte,carrot',
  tomato: 'tomate,tomato',
  leaf: 'laitue,mâche,roquette,épinard,chou,kale,blette,bette,batavia,mesclun,iceberg,romaine,jeune pousse,cresson,salade verte,basilic,persil,coriandre,menthe,ciboulette,spinach',
  redcabbage: 'chou rouge',
  endive: 'endive,chicon',
  cucumber: 'concombre,courgette,cornichon,pickles,cucumber',
  mushroom: 'champignon,cèpe,girolle,pleurote,shiitake,morille,truffe,mushroom',
  corn: 'maïs,corn',
  eggplant: 'aubergine',
  pepper: 'poivron,piment,jalapeno',
  greenpepper: 'poivron vert',
  yellowpepper: 'poivron jaune',
  onion: 'oignon,onion',
  redonion: 'oignon rouge',
  shallot: 'échalote',
  garlic: 'ail,garlic',
  pumpkin: 'potiron,potimarron,courge,citrouille,butternut,pumpkin',
  greenbeans: 'haricot vert,haricot plat',
  yellowbeans: 'haricot beurre',
  root: 'betterave',
  radish: 'radis',
  turnip: 'navet,panais,céleri rave,rutabaga,salsifis,topinambour',
  vegetables:
    'légume,macédoine,jardinière,asperge,poireau,céleri,fenouil,artichaut,cœur de palmier,pousse de soja,germe de soja,petit pois carotte,ratatouille,poêlée,crudité',
  // Graines, matières grasses, bocaux, sauces
  nuts: 'noix,amande,noisette,noix de cajou,cajou,pécan,macadamia,pistache,pignon,châtaigne,marron,fruit sec,fruit à coque,oléagineux,almond,nut,mélange apéritif',
  peanut: 'cacahuète,arachide,peanut,cacahouète',
  seeds: 'graine,chia,lin,sésame,tournesol,pavot,seed',
  olive: 'olive,olive verte',
  blackolive: 'olive noire',
  oil: 'huile,vinaigrette,oil',
  coconutoil: 'huile de coco',
  vinegar: 'vinaigre,balsamique',
  jar: 'miel,honey',
  jam: 'confiture,gelée,marmelade,compotée,jam',
  spread: 'pâte à tartiner,nutella,crème de marron,crème de spéculoos,nocciolata',
  nutbutter:
    'beurre de cacahuète,beurre de cacahuètes,beurre d amande,beurre de noisette,purée d amande,purée de cacahuète,purée de noisette,purée de sésame,purée de cajou,tahin,tahini,peanut butter,almond butter,beurre de cacahouète,purée de cacahouète',
  cocoa: 'cacao,poudre chocolatée,poudre de cacao,chocolat en poudre,nesquik,banania,ovomaltine',
  syrup: 'sirop,agave,maple syrup',
  sauce:
    'sauce,ketchup,harissa,sriracha,tabasco,coulis,pesto rosso,concentré de tomate,tomato ketchup',
  mustard: 'moutarde,sauce curry,sauce au curry,sauce moutarde',
  mayonnaise:
    'mayonnaise,mayo,béchamel,sauce béchamel,sauce blanche,sauce césar,sauce caesar,sauce tartare,sauce yaourt,aïoli',
  brownsauce: 'sauce barbecue,sauce bbq,sauce au poivre,sauce poivre,sauce brune',
  soysauce: 'sauce soja,sauce soya,sauce teriyaki,nuoc mam,sauce nuoc mam',
  pesto: 'pesto,sauce pesto',
  hummus: 'houmous,hummus',
  guacamole: 'guacamole',
  creamdip: 'tzatziki,raïta',
  pinkdip: 'tarama',
  darkdip: 'tapenade,caviar d aubergine',
  // Sucré, boulangerie, apéritif
  chocolate: 'chocolat,chocolate,lindt,toblerone,ferrero,côte d or',
  milkchocolate: 'chocolat au lait,milka',
  whitechocolate: 'chocolat blanc',
  bar: 'barre,bar,protein bar,barebells',
  cerealbar: 'barre de céréales,barre céréales,barre céréalière,barre granola,barre aux fruits',
  chocolatebar:
    'barre chocolatée,barre au chocolat,barre chocolat,snickers,twix,mars,bounty,kit kat,kitkat,lion,kinder,balisto',
  cookie:
    'cookie,biscuit,sablé,spéculoos,petit beurre,petit écolier,galette bretonne,boudoir,palet,palmier,macaron,oreo,prince,belvita,granola biscuit,pépito,palmito,mikado,bn',
  croissant:
    'croissant,pain au chocolat,chocolatine,pain aux raisins,chausson,viennoiserie,kouign amann',
  brioche:
    'brioche,pain au lait,pain brioché,pain à burger,pain burger,pain hamburger,bun,chouquette,gougère,panettone,chou à la crème,pitch',
  cake: 'gâteau,cake,cheesecake,fraisier,charlotte,tiramisu,éclair,mille feuille,paris brest,quatre quarts,far breton,baba,profiterole,pâtisserie,bûche,génoise,napolitain,opéra,carrot cake,forêt noire,savane',
  chocolatecake: 'gâteau au chocolat,brownie,fondant,moelleux,éclair au chocolat,cake au chocolat',
  muffin: 'muffin,cupcake,madeleine,financier,cannelé,bowl cake,bowlcake,mug cake',
  pie: 'tarte,tartelette,crumble,clafoutis,galette des rois',
  quiche: 'quiche,tourte,tarte salée,tarte au citron,flan pâtissier',
  icecream: 'glace,crème glacée,ice cream,cornet,esquimau,magnum,ben jerry,häagen dazs,carte d or',
  sorbet: 'sorbet',
  donut: 'donut,beignet,churros',
  candy:
    'bonbon,guimauve,marshmallow,chamallow,nougat,caramel,réglisse,sucette,pâte de fruits,pâte d amande,haribo,meringue,chewing gum,smarties,maltesers,dragibus,tagada,carambar,toffifee,skittles,m m s',
  sugar: 'sucre,cassonade,édulcorant,stévia,sucralose',
  chips:
    'chips,cracker,nachos,doritos,pringles,biscuit apéritif,biscuit salé,tortilla chips,lays,tuc,curly,monster munch',
  popcorn: 'pop corn,popcorn',
  // Plats
  burger: 'burger,hamburger,cheeseburger,big mac,mcdo,whopper',
  pizza: 'pizza,calzone,flammekueche,tarte flambée,pissaladière',
  sandwich: 'sandwich,club sandwich,panini,croque,kebab,döner,pan bagnat,jambon beurre',
  wrap: 'wrap,burrito,tacos,fajita,quesadilla',
  hotdog: 'hot dog,hotdog',
  sushi: 'sushi,maki,sashimi,nigiri,california roll,california,chirashi,onigiri',
  soup: 'soupe,velouté,potage,bouillon,gaspacho,minestrone,soup',
  salad: 'salade,poke,poke bowl,bowl,taboulé,coleslaw,céleri rémoulade',
  dish: 'plat,curry,tajine,chili,cassoulet,choucroute,pot au feu,bœuf bourguignon,blanquette,coq au vin,ragoût,sauté,wok,paupiette,butter chicken,tikka,colombo,mafé,fondue',
  gratin:
    'gratin,lasagne,hachis parmentier,parmentier,tartiflette,moussaka,cannelloni,brandade,soufflé,endive au jambon',
  skewer: 'brochette,yakitori,souvlaki',
  // Boissons
  coffee: 'café,espresso,expresso,cappuccino,latte,coffee,nespresso,nescafé,ricoré,senseo',
  tea: 'thé,tisane,infusion,matcha,tea',
  hotchocolate: 'chocolat chaud,lait chocolaté,boisson chocolatée',
  juice: 'jus,nectar,boisson,multifruit,juice,oasis,tropico,tropicana,capri sun',
  tomatojuice: 'jus de tomate',
  grapejuice: 'jus de raisin',
  applejuice: 'jus de pomme,jus d ananas,jus de citron,citronnade',
  smoothie: 'smoothie,milkshake,milk shake,sirop à l eau',
  icedtea: 'thé glacé,ice tea,iced tea,lipton',
  water: 'eau,water,perrier,badoit,evian,volvic,cristaline,vittel,san pellegrino,contrex,hépar',
  can: 'soda,cola,coca,pepsi,fanta,orangina,sprite,limonade,schweppes',
  dietsoda:
    'soda zéro,soda light,coca zéro,coca light,coca cola zéro,coca cola light,cola zéro,pepsi zéro,pepsi max,coca sans sucre,coca cola sans sucre',
  energydrink:
    'boisson énergisante,boisson énergétique,red bull,redbull,monster,energy drink,isostar,gatorade,powerade',
  wine: 'vin,vin rouge,sangria,porto,wine',
  whitewine: 'vin blanc,champagne,cidre,prosecco,crémant',
  rosewine: 'vin rosé,rosé,kir',
  beer: 'bière,panaché,beer,heineken,leffe,1664,desperados,kronenbourg',
  darkbeer: 'bière brune,bière ambrée',
  cocktail:
    'cocktail,alcool,whisky,vodka,rhum,gin,tequila,pastis,ricard,mojito,spritz,punch,liqueur,eau de vie',
};

/** Mots vagues : morceau, cuisson. Une viande, faute de mieux. */
const VAGUE = 'steak,steack,haché,émincé,rôti,escalope,côte,grillade,carpaccio,tartare,jarret';

/** « Sans sucres ajoutés », « goût noisette » : le mot qui suit ne dit pas ce qu'est l'aliment. */
const BEFORE_OTHER = 'sans,ni,goût,saveur,arôme,parfum';

/** Mots d'un nom, sans accent ni pluriel ; « pâtes » garde le sien, pour ne pas devenir « pâté ». */
function words(text: string): string[] {
  return foldText(text)
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 && w !== 'pates' ? w.replace(/[sx]$/, '') : w));
}

let known: Map<string, string> | null = null;
function dictionary(): Map<string, string> {
  if (known) return known;
  known = new Map();
  for (const [picture, list] of Object.entries(FOOD_WORDS))
    for (const phrase of list.split(','))
      known.set((phrase[0] === '^' ? '^' : '') + words(phrase).join(' '), picture);
  return known;
}

/** Dessin d'un aliment, d'après son nom ; UNKNOWN_FOOD si rien n'est reconnu. */
export function foodPicture(name: string): string {
  const all = dictionary();
  const list = words(name);
  const beforeOther = words(BEFORE_OTHER);
  for (let i = 0; i < list.length; i++) {
    if (beforeOther.includes(list[i - 1] ?? '')) continue;
    for (let n = Math.min(4, list.length - i); n > 0; n--) {
      const phrase = list.slice(i, i + n).join(' ');
      const found = (i === 0 && all.get(`^${phrase}`)) || all.get(phrase);
      if (found) return found;
    }
  }
  const vague = words(VAGUE);
  return list.some((w) => vague.includes(w)) ? 'meat' : UNKNOWN_FOOD;
}

/** Premier mot du nom d'un repas : son moment ; un éclair avant la séance, un shaker après. */
const MEAL_WORDS: Readonly<Record<string, string>> = {
  morning: 'matin,petit', // « Petit-déjeuner »
  noon: 'dejeuner,midi',
  snack: 'collation,gouter',
  evening: 'diner,soir',
  before: 'pre', // « Pré-séance (−90 min) »
  shake: 'post',
};

/** Dessin d'un repas, d'après son nom ; UNKNOWN_FOOD pour un nom inattendu. */
export function mealPicture(mealName: string): string {
  const first = foldText(mealName).split(' ')[0]!;
  const meals = Object.entries(MEAL_WORDS);
  return meals.find(([, names]) => names.split(',').includes(first))?.[0] ?? UNKNOWN_FOOD;
}
