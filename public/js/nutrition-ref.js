/**
 * General nutritional reference per 100 g edible portion (compiled from standard USDA/IFCT public food tables).
 * Clearly labelled on the UI as approximate general reference that varies by fruit variety, ripeness, and serving size.
 * Contains NO medical or disease-cure claims.
 */
const NUTRITION_REFERENCE = {
  apple: {
    calories: 52, carbs: '13.8 g', sugars: '10.4 g', fibre: '2.4 g', protein: '0.3 g', fat: '0.2 g',
    vitamins: 'Vitamin C, Vitamin B6', minerals: 'Potassium', antioxidants: 'Quercetin, Catechin',
    servingIdeas: 'Enjoy fresh slices with nut butter, toss into salads, or stew lightly with cinnamon.',
    storage: 'Store in the refrigerator crisper drawer (1–4°C) for up to 2–3 weeks.'
  },
  banana: {
    calories: 89, carbs: '22.8 g', sugars: '12.2 g', fibre: '2.6 g', protein: '1.1 g', fat: '0.3 g',
    vitamins: 'Vitamin B6, Vitamin C', minerals: 'Potassium, Magnesium', antioxidants: 'Dopamine, Catechins',
    servingIdeas: 'Blend into smoothies, slice over oatmeal, or freeze for a natural dessert.',
    storage: 'Keep at room temperature away from direct sunlight until ripe.'
  },
  mango: {
    calories: 60, carbs: '15.0 g', sugars: '13.7 g', fibre: '1.6 g', protein: '0.8 g', fat: '0.4 g',
    vitamins: 'Vitamin C, Vitamin A, Folate', minerals: 'Potassium, Copper', antioxidants: 'Beta-carotene, Mangiferin',
    servingIdeas: 'Serve chilled cubes, blend into lassi, or dice into fresh salsa.',
    storage: 'Ripen at room temperature; refrigerate ripe mangoes for 3–5 days.'
  },
  orange: {
    calories: 47, carbs: '11.8 g', sugars: '9.4 g', fibre: '2.4 g', protein: '0.9 g', fat: '0.1 g',
    vitamins: 'Vitamin C, Folate, Thiamine', minerals: 'Potassium, Calcium', antioxidants: 'Hesperidin, Flavonoids',
    servingIdeas: 'Peel for fresh segments or cold-press for morning juice.',
    storage: 'Store in a cool, airy place for a week or refrigerate up to 2–3 weeks.'
  },
  grapes: {
    calories: 69, carbs: '18.1 g', sugars: '15.5 g', fibre: '0.9 g', protein: '0.7 g', fat: '0.2 g',
    vitamins: 'Vitamin K, Vitamin C', minerals: 'Potassium, Copper', antioxidants: 'Resveratrol, Anthocyanins',
    servingIdeas: 'Rinse just before eating, freeze for snacking, or pair with cheese.',
    storage: 'Refrigerate unwashed in a ventilated container; rinse right before serving.'
  },
  pomegranate: {
    calories: 83, carbs: '18.7 g', sugars: '13.7 g', fibre: '4.0 g', protein: '1.7 g', fat: '1.2 g',
    vitamins: 'Vitamin C, Vitamin K, Folate', minerals: 'Potassium', antioxidants: 'Punicalagins, Anthocyanins',
    servingIdeas: 'Sprinkle arils over curd, raita, chaat, or grain bowls.',
    storage: 'Whole fruits keep at room temperature for 1 week or in the fridge up to 1 month.'
  },
  watermelon: {
    calories: 30, carbs: '7.6 g', sugars: '6.2 g', fibre: '0.4 g', protein: '0.6 g', fat: '0.2 g',
    vitamins: 'Vitamin C, Vitamin A', minerals: 'Potassium, Magnesium', antioxidants: 'Lycopene, Citrulline',
    servingIdeas: 'Serve chilled wedges, cube with mint, or blend into refreshing coolers.',
    storage: 'Keep whole uncut melon cool; refrigerate cut pieces covered for 3–4 days.'
  },
  papaya: {
    calories: 43, carbs: '10.8 g', sugars: '7.8 g', fibre: '1.7 g', protein: '0.5 g', fat: '0.3 g',
    vitamins: 'Vitamin C, Vitamin A, Folate', minerals: 'Potassium, Magnesium', antioxidants: 'Lycopene, Beta-carotene',
    servingIdeas: 'Drizzle with lime juice for breakfast or blend into tropical smoothies.',
    storage: 'Ripen at room temperature until skin turns golden-yellow; refrigerate once ripe.'
  },
  pineapple: {
    calories: 50, carbs: '13.1 g', sugars: '9.9 g', fibre: '1.4 g', protein: '0.5 g', fat: '0.1 g',
    vitamins: 'Vitamin C, Vitamin B6', minerals: 'Manganese, Copper', antioxidants: 'Flavonoids, Phenolic acids',
    servingIdeas: 'Grill slices lightly, dice into fruit salads, or enjoy fresh spears.',
    storage: 'Keep whole pineapple at room temp for 1–2 days; refrigerate cut chunks airtight.'
  },
  guava: {
    calories: 68, carbs: '14.3 g', sugars: '8.9 g', fibre: '5.4 g', protein: '2.6 g', fat: '1.0 g',
    vitamins: 'Vitamin C, Vitamin A, Folate', minerals: 'Potassium, Magnesium', antioxidants: 'Lycopene, Polyphenols',
    servingIdeas: 'Slice fresh with a pinch of rock salt or blend into spiced guava juice.',
    storage: 'Ripen on counter; store ripe guavas in the refrigerator for 3–4 days.'
  },
  strawberry: {
    calories: 32, carbs: '7.7 g', sugars: '4.9 g', fibre: '2.0 g', protein: '0.7 g', fat: '0.3 g',
    vitamins: 'Vitamin C, Folate', minerals: 'Manganese, Potassium', antioxidants: 'Anthocyanins, Ellagic acid',
    servingIdeas: 'Top yoghurt bowls, slice over pancakes, or dip in dark chocolate.',
    storage: 'Refrigerate unwashed in a dry breathable box; wash right before eating.'
  },
  blueberry: {
    calories: 57, carbs: '14.5 g', sugars: '10.0 g', fibre: '2.4 g', protein: '0.7 g', fat: '0.3 g',
    vitamins: 'Vitamin C, Vitamin K', minerals: 'Manganese', antioxidants: 'Anthocyanins, Pterostilbene',
    servingIdeas: 'Fold into overnight oats, muffins, or fresh fruit salads.',
    storage: 'Keep refrigerated and dry; wash only when ready to eat.'
  },
  kiwi: {
    calories: 61, carbs: '14.7 g', sugars: '9.0 g', fibre: '3.0 g', protein: '1.1 g', fat: '0.5 g',
    vitamins: 'Vitamin C, Vitamin K, Vitamin E', minerals: 'Potassium, Copper', antioxidants: 'Lutein, Polyphenols',
    servingIdeas: 'Halve and scoop with a spoon, or slice onto fruit tarts and smoothie bowls.',
    storage: 'Ripen at room temperature; refrigerate ripe kiwis up to 1–2 weeks.'
  },
  dragon: {
    calories: 60, carbs: '13.0 g', sugars: '8.0 g', fibre: '3.0 g', protein: '1.2 g', fat: '0.4 g',
    vitamins: 'Vitamin C, B Vitamins', minerals: 'Iron, Magnesium', antioxidants: 'Betacyanins, Flavonoids',
    servingIdeas: 'Chill, scoop into melon balls, or blend into vibrant smoothie bowls.',
    storage: 'Refrigerate in a sealed bag for up to 5 days.'
  },
  avocado: {
    calories: 160, carbs: '8.5 g', sugars: '0.7 g', fibre: '6.7 g', protein: '2.0 g', fat: '14.7 g',
    vitamins: 'Vitamin K, Folate, Vitamin E, Vitamin C', minerals: 'Potassium, Magnesium', antioxidants: 'Lutein, Zeaxanthin',
    servingIdeas: 'Mash onto whole-grain toast, cube into salads, or whip into guacamole.',
    storage: 'Ripen at room temperature; refrigerate ripe avocados to slow softening.'
  },
  pear: {
    calories: 57, carbs: '15.2 g', sugars: '9.8 g', fibre: '3.1 g', protein: '0.4 g', fat: '0.1 g',
    vitamins: 'Vitamin C, Vitamin K', minerals: 'Potassium, Copper', antioxidants: 'Flavonoids, Procyanidins',
    servingIdeas: 'Slice fresh into green salads or poach gently with warm spices.',
    storage: 'Ripen at room temp until neck yields slightly, then refrigerate.'
  },
  cherry: {
    calories: 63, carbs: '16.0 g', sugars: '12.8 g', fibre: '2.1 g', protein: '1.1 g', fat: '0.2 g',
    vitamins: 'Vitamin C', minerals: 'Potassium', antioxidants: 'Anthocyanins, Polyphenols',
    servingIdeas: 'Enjoy chilled fresh cherries or pit and fold into breakfast bowls.',
    storage: 'Refrigerate unwashed with stems intact for best crispness.'
  }
};

function findNutritionForProduct(productName) {
  const lower = String(productName || '').toLowerCase();
  for (const [key, data] of Object.entries(NUTRITION_REFERENCE)) {
    if (lower.includes(key)) return { matchedKey: key, ...data };
  }
  return null;
}