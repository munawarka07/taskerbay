// TaskerBay Health: daily water, calories, protein and a 30-day meal plan.
// Everything here is a general estimate for healthy adults, not medical advice.

const ACT = { sedentary: [1.2, 0, "Mostly sitting"], light: [1.375, 0, "Light (walks, 1–3 workouts a week)"], moderate: [1.55, 250, "Moderate (3–5 workouts a week)"], active: [1.725, 500, "Active (6–7 workouts a week)"], athlete: [1.9, 750, "Very active (training twice a day / physical job)"] };
export const ACTIVITY = Object.fromEntries(Object.entries(ACT).map(([k, v]) => [k, v[2]]));
export const GOALS = { lose: "Lose weight", maintain: "Stay where I am", gain: "Build muscle / gain" };
export const DIETS = { any: "Everything", egg: "Vegetarian + eggs", veg: "Vegetarian", vegan: "Vegan" };
export const CUISINES = { mixed: "Mix of everything", in: "Indian", ar: "Arabic / Middle Eastern", we: "Western", as: "Asian" };
export const REGIONS = {
  in: [["in-kl", "Kerala"], ["in-hy", "Hyderabadi"], ["in-pj", "Punjabi / North"], ["in-sd", "South Indian"], ["in-gj", "Gujarati"], ["in-bn", "Bengali"]],
  ar: [["ar-em", "Emirati / Khaleeji"], ["ar-lb", "Lebanese"], ["ar-eg", "Egyptian"], ["ar-ma", "Moroccan"]],
  we: [["we-md", "Mediterranean"], ["we-it", "Italian"], ["we-mx", "Mexican"], ["we-us", "American"]],
  as: [["as-cn", "Chinese"], ["as-jp", "Japanese"], ["as-th", "Thai"], ["as-kr", "Korean"], ["as-ph", "Filipino"]] };
export const REGION_NAME = Object.fromEntries(Object.values(REGIONS).flat());
export const cuisineName = c => REGION_NAME[c] || { in: "Indian", ar: "Arabic", we: "Western", as: "Asian" }[c] || c;
export const CUISINE_CHIPS = { in: "🇮🇳 Indian", ar: "🥙 Arabic", we: "🥗 Western", as: "🥢 Asian" };
export const BUDGETS = { budget: ["💸", "Budget-friendly", "Lentils, eggs, rice, oats & seasonal veg"], balanced: ["⚖️", "Balanced", "A sensible mix"], premium: ["✨", "Premium", "Salmon, prawns, lamb, avocado & more"] };
// Ingredient groups people often exclude or like; free text is matched too.
export const GROUPS = { dairy: ["yogurt", "curd", "milk", "cheese", "paneer", "labneh", "feta", "laban", "buttermilk", "raita", "whey"], nuts: ["almond", "nuts", "peanut", "cashew"], gluten: ["bread", "toast", "pita", "roti", "wrap", "tortilla", "noodle", "oats"], seafood: ["fish", "salmon", "prawn", "shrimp"], meat: ["chicken", "lamb", "beef", "turkey", "kofta"], eggs: ["egg", "omelette", "shakshuka"], soy: ["tofu", "soy", "edamame", "miso", "tempeh"], rice: ["rice", "biryani", "khichdi", "congee", "poha", "idli"] };
export const EXCLUDE_SUGGEST = ["dairy", "nuts", "gluten", "seafood", "eggs", "soy", "chicken", "lamb", "prawns", "fish", "paneer", "mushroom", "peanuts", "rice"];
export const LIKE_SUGGEST = ["chicken", "fish", "paneer", "eggs", "lentils", "chickpeas", "tofu", "oats", "rice", "salmon", "yogurt", "quinoa", "beans", "hummus"];
const norm = w => String(w || "").toLowerCase().trim().replace(/(es|s)$/, "");
const termsOf = w => { const k = String(w).toLowerCase().trim(); return GROUPS[k] || [norm(k)]; };
const textOf = m => (m.n + " " + m.x.map(x => x[2]).join(" ")).toLowerCase();
const hasAny = (m, words) => { const t = textOf(m); return words.some(w => termsOf(w).some(x => x && t.includes(x))); };
const PREMIUM = ["salmon", "prawn", "lamb", "avocado", "quinoa", "whey", "feta", "labneh", "berries"], CHEAP = ["dal", "lentil", "rice", "oats", "poha", "idli", "chana", "chickpea", "bean", "egg", "khichdi", "rajma", "sambar", "porridge", "roti", "banana"];
export const covered = (w, arr) => (arr || []).some(e => termsOf(e).some(t => norm(w).includes(t) || t.includes(norm(w))));
export const costOf = m => { const t = textOf(m); if (PREMIUM.some(w => t.includes(w))) return 3; return CHEAP.filter(w => t.includes(w)).length >= 1 && !/chicken|paneer|tofu|fish/.test(t) ? 1 : 2; };

const r10 = n => Math.round(n / 10) * 10, r50 = n => Math.round(n / 50) * 50, r100 = n => Math.round(n / 100) * 100;

export function bmi(h) { if (!h?.height_cm || !h?.weight_kg) return null; const m = h.height_cm / 100, v = h.weight_kg / (m * m); return { v: Math.round(v * 10) / 10, label: v < 18.5 ? "Below the healthy range" : v < 25 ? "Healthy range" : v < 30 ? "Above the healthy range" : "Well above the healthy range", tone: v < 18.5 || v >= 30 ? "warn" : v < 25 ? "ok" : "mid" }; }

export function waterTarget(h) { if (!h?.weight_kg) return 2500; const a = ACT[h.activity] || ACT.light; return Math.max(1500, Math.min(4500, r100(h.weight_kg * 35 + a[1]))); }

export function needs(h) {
  const w = +h.weight_kg, ht = +h.height_cm, age = +h.age || 30, a = ACT[h.activity] || ACT.light;
  const sexAdj = h.sex === "male" ? 5 : h.sex === "female" ? -161 : -78;
  const bmr = 10 * w + 6.25 * ht - 5 * age + sexAdj, tdee = bmr * a[0];
  const teen = h.age && h.age < 18, goal = teen && h.goal === "lose" ? "maintain" : h.goal;
  let kcal = goal === "lose" ? Math.max(tdee * 0.8, tdee - 500) : goal === "gain" ? tdee + 300 : tdee;
  const floor = h.sex === "male" ? 1500 : h.sex === "female" ? 1200 : 1400;
  kcal = r50(Math.max(floor, kcal));
  const B = bmi(h), refW = B && B.v >= 30 ? 25 * (ht / 100) ** 2 : w; // very high weight: base protein on a healthy-range weight
  const perKg = goal === "lose" ? 1.6 : goal === "gain" ? 1.8 : 1.2;
  const protein = Math.round(Math.min(refW * perKg, refW * 2.2));
  const fat = Math.round(kcal * 0.28 / 9), carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { bmr: Math.round(bmr), tdee: r50(tdee), kcal, protein, fat, carbs, goal, teen, water: h.water_ml || waterTarget(h) };
}

// Water split across the waking day: small, even sips, the last one an hour before bed.
const toMin = t => { const [a, b] = String(t || "07:00").split(":").map(Number); return a * 60 + (b || 0); };
export function waterSlots(h) {
  const target = h.water_ml || waterTarget(h), w = toMin(h.wake); let s = toMin(h.sleep) - 60; if (s <= w) s += 1440;
  const n = Math.max(5, Math.min(12, Math.ceil(target / 300))), step = (s - w) / n, sip = r10(target / n);
  return [...Array(n)].map((_, i) => { const m = Math.round(w + i * step) % 1440; return { at: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, min: Math.round(w + i * step), ml: sip, upto: sip * (i + 1) }; });
}
export const nowMin = (h, d = new Date()) => { const m = d.getHours() * 60 + d.getMinutes(); return m < toMin(h.wake) ? m + 1440 : m; };

/* ---------- meal library ----------
   d: vegan | veg | egg | meat   c: cuisines   k: kcal   p: protein (g)   x: parts [amount, unit, food] (amount null = to taste) */
const M = {
  breakfast: [
    { n: "Puttu & kadala curry", d: "vegan", c: "in in-kl", k: 430, p: 16, x: [[1, "cup", "puttu (steamed rice & coconut)"], [1, "cup", "black chickpea curry"], [1, "pc", "small banana"]] },
    { n: "Appam & egg stew", d: "egg", c: "in in-kl", k: 440, p: 18, x: [[2, "pc", "appam"], [2, "egg", "eggs in light coconut stew"], [null, "", "onion, ginger & curry leaves"]] },
    { n: "Khagina (spiced eggs) & roti", d: "egg", c: "in in-hy", k: 420, p: 24, x: [[3, "egg", "eggs scrambled with onion & green chilli"], [2, "pc", "roti"], [null, "", "mint & cucumber"]] },
    { n: "Aloo paratha (light) & curd", d: "veg", c: "in in-pj", k: 460, p: 15, x: [[2, "pc", "wholewheat paratha, little oil"], [150, "g", "curd"], [null, "", "pickle & onion"]] },
    { n: "Dosa with sambar & chutney", d: "vegan", c: "in in-sd in-kl", k: 430, p: 12, x: [[2, "pc", "plain dosa"], [1, "cup", "sambar"], [2, "tbsp", "coconut chutney"]] },
    { n: "Pesarattu (moong dosa)", d: "vegan", c: "in in-sd", k: 400, p: 18, x: [[2, "pc", "moong dal dosa"], [2, "tbsp", "ginger chutney"], [null, "", "onion & chilli"]] },
    { n: "Thepla & curd", d: "veg", c: "in in-gj", k: 420, p: 14, x: [[3, "pc", "methi thepla"], [150, "g", "curd"]] },
    { n: "Chire (flattened rice) with yogurt & banana", d: "veg", c: "in in-bn", k: 400, p: 13, x: [[60, "g", "flattened rice"], [150, "g", "yogurt"], [1, "pc", "banana"]] },
    { n: "Balaleet with omelette", d: "egg", c: "ar ar-em", k: 430, p: 17, x: [[80, "g", "vermicelli with cardamom & saffron"], [2, "egg", "thin omelette"]] },
    { n: "Manakish za'atar & labneh", d: "veg", c: "ar ar-lb", k: 440, p: 15, x: [[1, "pc", "wholewheat manakish"], [60, "g", "labneh"], [null, "", "tomato, mint & olives"]] },
    { n: "Moroccan eggs with tomato & cumin", d: "egg", c: "ar ar-ma", k: 390, p: 20, x: [[2, "egg", "eggs baked in tomato & cumin"], [1, "pc", "small khobz bread"]] },
    { n: "Frittata with spinach & salad", d: "egg", c: "we we-it we-md", k: 400, p: 24, x: [[3, "egg", "eggs with spinach & onion"], [20, "g", "parmesan"], [1, "slice", "wholegrain bread"]] },
    { n: "Huevos rancheros (light)", d: "egg", c: "we we-mx", k: 450, p: 22, x: [[2, "egg", "eggs"], [2, "pc", "small corn tortillas"], [100, "g", "black beans"], [null, "", "salsa"]] },
    { n: "Gyeran-mari (Korean egg roll) & rice", d: "egg", c: "as as-kr", k: 390, p: 19, x: [[3, "egg", "rolled omelette with veg"], [120, "g", "rice"], [null, "", "kimchi"]] },
    { n: "Tamagoyaki & onigiri", d: "egg", c: "as as-jp", k: 400, p: 19, x: [[2, "egg", "rolled egg"], [2, "pc", "rice balls with seaweed"]] },
    { n: "Steamed bao with egg & greens", d: "egg", c: "as as-cn", k: 400, p: 18, x: [[2, "pc", "small steamed buns"], [1, "egg", "egg"], [100, "g", "greens"]] },
    { n: "Champorado-style oat porridge", d: "veg", c: "as as-ph", k: 410, p: 15, x: [[60, "g", "oats & cocoa"], [250, "ml", "milk"], [1, "tsp", "sugar"]] },
    { n: "Overnight oats with berries", d: "veg", c: "we we-us", k: 430, p: 25, x: [[50, "g", "rolled oats"], [200, "g", "Greek yogurt"], [80, "g", "berries"], [1, "tsp", "honey"]] },
    { n: "Masala omelette & toast", d: "egg", c: "in in-pj in-hy", k: 420, p: 26, x: [[3, "egg", "eggs with onion, tomato & chilli"], [2, "slice", "wholegrain toast"], [1, "tsp", "oil"]] },
    { n: "Foul medames with pita", d: "vegan", c: "ar ar-eg ar-lb", k: 450, p: 20, x: [[200, "g", "fava beans"], [1, "tbsp", "olive oil & lemon"], [1, "pc", "wholewheat pita"], [null, "", "cucumber & tomato"]] },
    { n: "Moong dal chilla with paneer", d: "veg", c: "in in-pj in-gj", k: 440, p: 28, x: [[70, "g", "moong dal (soaked, ground)"], [60, "g", "paneer filling"], [2, "tbsp", "mint chutney"]] },
    { n: "Labneh, eggs & za'atar plate", d: "egg", c: "ar ar-lb ar-em", k: 450, p: 26, x: [[80, "g", "labneh"], [2, "egg", "boiled eggs"], [1, "pc", "wholewheat pita"], [null, "", "cucumber, olives & za'atar"]] },
    { n: "Tofu scramble wrap", d: "vegan", c: "we we-us we-mx", k: 430, p: 26, x: [[150, "g", "firm tofu"], [1, "pc", "wholewheat tortilla"], [50, "g", "spinach"], [0.25, "pc", "avocado"]] },
    { n: "Poha with peanuts & curd", d: "veg", c: "in in-gj in-bn", k: 420, p: 17, x: [[60, "g", "poha"], [20, "g", "peanuts"], [50, "g", "sprouts or peas"], [150, "g", "curd"]] },
    { n: "Shakshuka with feta", d: "egg", c: "ar ar-ma ar-lb we-md", k: 400, p: 22, x: [[2, "egg", "eggs"], [200, "g", "tomato & pepper sauce"], [30, "g", "feta"], [1, "slice", "wholegrain bread"]] },
    { n: "Peanut butter banana smoothie", d: "vegan", c: "we we-us", k: 450, p: 21, x: [[300, "ml", "soy milk"], [1, "pc", "banana"], [1, "tbsp", "peanut butter"], [30, "g", "oats"]] },
    { n: "Idli & sambar", d: "vegan", c: "in in-sd in-kl", k: 380, p: 14, x: [[3, "pc", "idli"], [1, "cup", "sambar"], [1, "tbsp", "coconut chutney"]] },
    { n: "Rice porridge with egg & greens", d: "egg", c: "as as-cn as-ph", k: 390, p: 20, x: [[200, "g", "rice porridge (congee)"], [1, "egg", "soft egg"], [80, "g", "bok choy or spinach"], [null, "", "ginger & spring onion"]] },
    { n: "Miso soup, tofu & rice", d: "vegan", c: "as as-jp", k: 380, p: 22, x: [[1, "cup", "miso soup"], [120, "g", "silken tofu"], [120, "g", "steamed rice"], [null, "", "seaweed & cucumber"]] },
    { n: "Chicken & cheese wholegrain sandwich", d: "meat", c: "we we-us", k: 420, p: 32, x: [[2, "slice", "wholegrain bread"], [80, "g", "sliced chicken breast"], [20, "g", "cheese"], [null, "", "lettuce & tomato"]] },
  ],
  lunch: [
    { n: "Kerala meals: red rice, sambar, avial & thoran", d: "vegan", c: "in in-kl", k: 580, p: 18, x: [[160, "g", "Kerala red rice"], [1, "cup", "sambar"], [0.75, "cup", "avial"], [0.5, "cup", "cabbage thoran"]] },
    { n: "Chicken varutharacha curry & red rice", d: "meat", c: "in in-kl", k: 600, p: 40, x: [[150, "g", "chicken in roasted coconut gravy"], [150, "g", "red rice"], [null, "", "cucumber salad"]] },
    { n: "Bagara rice & dalcha", d: "vegan", c: "in in-hy", k: 550, p: 18, x: [[150, "g", "bagara rice"], [1.25, "cup", "lentil & vegetable dalcha"], [null, "", "onion salad"]] },
    { n: "Hyderabadi chicken 65 (grilled) & salad", d: "meat", c: "in in-hy", k: 540, p: 44, x: [[170, "g", "grilled spiced chicken"], [1, "pc", "roti"], [null, "", "salad & mint chutney"]] },
    { n: "Chole & roti", d: "vegan", c: "in in-pj", k: 540, p: 20, x: [[1.25, "cup", "chole"], [2, "pc", "roti"], [null, "", "onion & lemon"]] },
    { n: "Dal makhani (light) & jeera rice", d: "veg", c: "in in-pj", k: 560, p: 20, x: [[1, "cup", "dal makhani, less butter"], [150, "g", "jeera rice"], [null, "", "salad"]] },
    { n: "Curd rice & beans poriyal", d: "veg", c: "in in-sd", k: 480, p: 14, x: [[1.5, "cup", "curd rice"], [1, "cup", "beans poriyal"], [null, "", "pickle"]] },
    { n: "Chettinad chicken & rice", d: "meat", c: "in in-sd", k: 590, p: 40, x: [[150, "g", "Chettinad chicken"], [150, "g", "rice"], [null, "", "rasam"]] },
    { n: "Gujarati dal, bhaat & shaak", d: "vegan", c: "in in-gj", k: 520, p: 16, x: [[1, "cup", "sweet-sour Gujarati dal"], [150, "g", "rice"], [1, "cup", "vegetable shaak"], [1, "pc", "roti"]] },
    { n: "Macher jhol & rice", d: "meat", c: "in in-bn", k: 560, p: 36, x: [[150, "g", "fish in light mustard curry"], [150, "g", "rice"], [null, "", "greens"]] },
    { n: "Chicken machboos", d: "meat", c: "ar ar-em", k: 600, p: 42, x: [[150, "g", "chicken"], [150, "g", "spiced rice with loomi"], [null, "", "daqoos tomato salsa"]] },
    { n: "Shish tawook & fattoush", d: "meat", c: "ar ar-lb", k: 560, p: 44, x: [[160, "g", "shish tawook"], [1, "cup", "fattoush"], [2, "tbsp", "garlic yogurt dip"]] },
    { n: "Koshari (lighter)", d: "vegan", c: "ar ar-eg", k: 560, p: 18, x: [[1.5, "cup", "lentils, rice & pasta"], [0.5, "cup", "spiced tomato sauce"], [null, "", "crispy onions (a few)"]] },
    { n: "Harira soup & bread", d: "vegan", c: "ar ar-ma", k: 460, p: 20, x: [[1.5, "cup", "harira (lentil & chickpea soup)"], [1, "pc", "small khobz"], [2, "pc", "dates"]] },
    { n: "Wholewheat pasta with chicken & tomato", d: "meat", c: "we we-it", k: 590, p: 42, x: [[80, "g", "wholewheat pasta (dry)"], [120, "g", "chicken"], [1, "cup", "tomato & basil sauce"]] },
    { n: "Greek salad with chickpeas & feta", d: "veg", c: "we we-md", k: 520, p: 20, x: [[120, "g", "chickpeas"], [40, "g", "feta"], [null, "", "tomato, cucumber, olives"], [1, "pc", "small pita"]] },
    { n: "Chicken fajita bowl", d: "meat", c: "we we-mx", k: 560, p: 42, x: [[150, "g", "chicken"], [120, "g", "rice"], [null, "", "peppers, onion & salsa"]] },
    { n: "Chicken & avocado grain bowl", d: "meat", c: "we we-us", k: 580, p: 40, x: [[140, "g", "chicken"], [130, "g", "brown rice"], [0.25, "pc", "avocado"], [null, "", "greens & corn"]] },
    { n: "Thai green curry with chicken & rice", d: "meat", c: "as as-th", k: 590, p: 36, x: [[140, "g", "chicken"], [1, "cup", "green curry (light coconut)"], [130, "g", "jasmine rice"]] },
    { n: "Tofu pad thai (lighter)", d: "vegan", c: "as as-th", k: 540, p: 22, x: [[70, "g", "rice noodles"], [130, "g", "tofu"], [null, "", "bean sprouts & peanuts"]] },
    { n: "Bibimbap with egg", d: "egg", c: "as as-kr", k: 560, p: 22, x: [[150, "g", "rice"], [1, "egg", "fried egg"], [200, "g", "seasoned vegetables"], [1, "tbsp", "gochujang"]] },
    { n: "Salmon teriyaki bowl", d: "meat", c: "as as-jp", k: 600, p: 38, x: [[140, "g", "salmon"], [140, "g", "rice"], [null, "", "cucumber & edamame"]] },
    { n: "Steamed fish with ginger & rice", d: "meat", c: "as as-cn", k: 520, p: 38, x: [[160, "g", "white fish"], [140, "g", "rice"], [150, "g", "bok choy"]] },
    { n: "Chicken adobo & rice", d: "meat", c: "as as-ph", k: 600, p: 40, x: [[150, "g", "chicken adobo"], [140, "g", "rice"], [null, "", "steamed greens"]] },
    { n: "Light chicken biryani & raita", d: "meat", c: "in in-hy", k: 600, p: 42, x: [[150, "g", "chicken"], [150, "g", "cooked basmati"], [1, "cup", "raita"], [null, "", "salad"]] },
    { n: "Chicken shawarma bowl", d: "meat", c: "ar ar-lb ar-em", k: 580, p: 44, x: [[150, "g", "grilled chicken"], [150, "g", "rice"], [2, "tbsp", "hummus"], [null, "", "salad & pickles"]] },
    { n: "Rajma chawal", d: "veg", c: "in in-pj", k: 560, p: 22, x: [[1, "cup", "rajma curry"], [150, "g", "rice"], [100, "g", "curd"], [null, "", "salad"]] },
    { n: "Chickpea & quinoa salad", d: "veg", c: "ar we we-md", k: 540, p: 22, x: [[120, "g", "chickpeas"], [150, "g", "cooked quinoa"], [30, "g", "feta"], [1, "tbsp", "olive oil & lemon"]] },
    { n: "Dal, sabzi & roti", d: "vegan", c: "in in-pj in-gj", k: 540, p: 24, x: [[1.5, "cup", "dal"], [2, "pc", "roti"], [1, "cup", "vegetable sabzi"], [null, "", "salad"]] },
    { n: "Salmon, sweet potato & greens", d: "meat", c: "we", k: 590, p: 38, x: [[150, "g", "salmon"], [200, "g", "sweet potato"], [100, "g", "broccoli"]] },
    { n: "Tofu stir-fry with brown rice", d: "vegan", c: "as as-cn", k: 520, p: 26, x: [[150, "g", "tofu"], [200, "g", "mixed vegetables"], [150, "g", "brown rice"], [1, "tbsp", "soy sauce"]] },
    { n: "Kerala fish curry & rice", d: "meat", c: "in in-kl", k: 560, p: 36, x: [[150, "g", "fish"], [150, "g", "rice"], [1, "cup", "vegetable thoran"]] },
    { n: "Mujaddara with yogurt", d: "veg", c: "ar ar-lb", k: 560, p: 22, x: [[1.5, "cup", "lentils & rice"], [150, "g", "yogurt"], [null, "", "fattoush salad"]] },
    { n: "Chicken teriyaki rice bowl", d: "meat", c: "as as-jp", k: 580, p: 40, x: [[150, "g", "chicken"], [150, "g", "rice"], [150, "g", "vegetables"]] },
    { n: "Paneer tikka wrap", d: "veg", c: "in in-pj", k: 560, p: 28, x: [[100, "g", "paneer tikka"], [1, "pc", "wholewheat wrap"], [null, "", "onion & peppers"], [2, "tbsp", "mint yogurt"]] },
    { n: "Egg & vegetable fried rice", d: "egg", c: "as as-cn", k: 520, p: 22, x: [[2, "egg", "eggs"], [150, "g", "rice"], [150, "g", "vegetables"], [1, "tsp", "oil"]] },
    { n: "Black bean burrito bowl", d: "vegan", c: "we we-mx", k: 560, p: 20, x: [[150, "g", "black beans"], [150, "g", "rice"], [null, "", "salsa & corn"], [0.25, "pc", "avocado"]] },
    { n: "Falafel bowl with tahini", d: "vegan", c: "ar ar-lb ar-eg", k: 560, p: 20, x: [[5, "pc", "baked falafel"], [1, "pc", "wholewheat pita"], [1, "tbsp", "tahini"], [null, "", "tabbouleh"]] },
  ],
  snack: [
    { n: "Steamed nendran banana", d: "vegan", c: "in in-kl", k: 180, p: 2, x: [[1, "pc", "nendran banana"], [10, "pc", "peanuts"]] },
    { n: "Dhokla", d: "veg", c: "in in-gj", k: 200, p: 9, x: [[4, "pc", "khaman dhokla"], [1, "tbsp", "green chutney"]] },
    { n: "Sundal (spiced chickpeas)", d: "vegan", c: "in in-sd in-kl", k: 180, p: 9, x: [[0.75, "cup", "chickpea sundal with coconut"]] },
    { n: "Jhal muri (puffed rice)", d: "vegan", c: "in in-bn", k: 170, p: 5, x: [[1.5, "cup", "puffed rice with peanuts & veg"]] },
    { n: "Lassi (unsweetened) & nuts", d: "veg", c: "in in-pj", k: 200, p: 10, x: [[250, "ml", "salted lassi"], [10, "g", "almonds"]] },
    { n: "Onigiri", d: "vegan", c: "as as-jp", k: 200, p: 5, x: [[2, "pc", "rice balls with seaweed"]] },
    { n: "Kimchi & tofu cubes", d: "vegan", c: "as as-kr", k: 150, p: 12, x: [[100, "g", "firm tofu"], [60, "g", "kimchi"]] },
    { n: "Greek yogurt & almonds", d: "veg", c: "we ar", k: 210, p: 17, x: [[150, "g", "Greek yogurt"], [15, "g", "almonds"]] },
    { n: "Roasted chana", d: "vegan", c: "in in-pj in-sd", k: 160, p: 9, x: [[40, "g", "roasted chickpeas"]] },
    { n: "Apple & peanut butter", d: "vegan", c: "we", k: 190, p: 4, x: [[1, "pc", "apple"], [1, "tbsp", "peanut butter"]] },
    { n: "Hummus & carrot sticks", d: "vegan", c: "ar ar-lb we-md", k: 180, p: 6, x: [[60, "g", "hummus"], [150, "g", "carrots & cucumber"]] },
    { n: "Boiled eggs & cucumber", d: "egg", c: "we in", k: 160, p: 13, x: [[2, "egg", "boiled eggs"], [null, "", "cucumber"]] },
    { n: "Dates & almonds", d: "vegan", c: "ar ar-em ar-ma", k: 200, p: 4, x: [[3, "pc", "dates"], [10, "pc", "almonds"]] },
    { n: "Edamame", d: "vegan", c: "as as-jp as-cn", k: 150, p: 13, x: [[120, "g", "edamame"]] },
    { n: "Buttermilk & sprouts chaat", d: "veg", c: "in in-gj in-kl in-sd", k: 170, p: 11, x: [[250, "ml", "buttermilk"], [80, "g", "sprouts chaat"]] },
    { n: "Laban & mixed nuts", d: "veg", c: "ar ar-em", k: 190, p: 10, x: [[250, "ml", "laban"], [10, "g", "mixed nuts"]] },
    { n: "Protein shake with milk", d: "veg", c: "we", k: 240, p: 32, x: [[1, "scoop", "whey protein"], [250, "ml", "milk"]] },
  ],
  dinner: [
    { n: "Kappa & fish curry", d: "meat", c: "in in-kl", k: 520, p: 32, x: [[200, "g", "boiled tapioca"], [140, "g", "fish curry"], [null, "", "kanthari chutney"]] },
    { n: "Vegetable thoran & red rice", d: "vegan", c: "in in-kl", k: 460, p: 14, x: [[150, "g", "red rice"], [1, "cup", "thoran"], [1, "cup", "moru curry"]] },
    { n: "Haleem-style lentil & chicken stew", d: "meat", c: "in in-hy", k: 480, p: 38, x: [[1.5, "cup", "wheat, lentil & chicken haleem (lighter)"], [null, "", "fried onion, mint & lemon"]] },
    { n: "Tandoori chicken & salad", d: "meat", c: "in in-pj", k: 450, p: 45, x: [[200, "g", "tandoori chicken"], [1, "pc", "roti"], [null, "", "onion salad & mint chutney"]] },
    { n: "Paneer bhurji & roti", d: "veg", c: "in in-pj", k: 500, p: 28, x: [[120, "g", "paneer bhurji"], [2, "pc", "roti"]] },
    { n: "Rasam rice & egg poriyal", d: "egg", c: "in in-sd", k: 460, p: 20, x: [[150, "g", "rice with rasam"], [2, "egg", "egg poriyal"], [null, "", "beans"]] },
    { n: "Kadhi & khichdi", d: "veg", c: "in in-gj", k: 470, p: 17, x: [[1, "cup", "Gujarati kadhi"], [1.25, "cup", "khichdi"]] },
    { n: "Moong dal, rice & aloo posto (light)", d: "vegan", c: "in in-bn", k: 480, p: 16, x: [[1, "cup", "moong dal"], [130, "g", "rice"], [0.5, "cup", "aloo posto"]] },
    { n: "Harees", d: "meat", c: "ar ar-em", k: 480, p: 34, x: [[1.5, "cup", "wheat & chicken harees"], [null, "", "cucumber & tomato"]] },
    { n: "Fish saloona & rice", d: "meat", c: "ar ar-em", k: 480, p: 36, x: [[150, "g", "fish in tomato saloona"], [120, "g", "rice"]] },
    { n: "Molokhia with chicken & rice", d: "meat", c: "ar ar-eg", k: 520, p: 38, x: [[1, "cup", "molokhia"], [130, "g", "chicken"], [120, "g", "rice"]] },
    { n: "Chicken & vegetable tagine with couscous", d: "meat", c: "ar ar-ma", k: 520, p: 38, x: [[140, "g", "chicken"], [200, "g", "tagine vegetables"], [120, "g", "couscous"]] },
    { n: "Minestrone & wholegrain bread", d: "vegan", c: "we we-it", k: 430, p: 16, x: [[2, "cup", "minestrone with beans"], [1, "slice", "wholegrain bread"]] },
    { n: "Lentil bolognese pasta", d: "vegan", c: "we we-it", k: 520, p: 24, x: [[70, "g", "wholewheat pasta (dry)"], [1, "cup", "lentil bolognese"]] },
    { n: "Bean & veggie tacos", d: "vegan", c: "we we-mx", k: 470, p: 18, x: [[3, "pc", "corn tortillas"], [150, "g", "beans & peppers"], [null, "", "salsa & lettuce"]] },
    { n: "Chicken & vegetable chili", d: "meat", c: "we we-us we-mx", k: 480, p: 38, x: [[130, "g", "chicken"], [100, "g", "kidney beans"], [null, "", "tomato, peppers & spices"]] },
    { n: "Mapo tofu & rice", d: "vegan", c: "as as-cn", k: 500, p: 24, x: [[180, "g", "tofu"], [120, "g", "rice"], [null, "", "greens"]] },
    { n: "Soba with tofu & greens", d: "vegan", c: "as as-jp", k: 470, p: 22, x: [[80, "g", "soba (dry)"], [120, "g", "tofu"], [100, "g", "spinach"]] },
    { n: "Chicken pad krapow & rice", d: "meat", c: "as as-th", k: 540, p: 40, x: [[150, "g", "chicken with holy basil"], [130, "g", "rice"], [null, "", "cucumber"]] },
    { n: "Kimchi tofu stew & rice", d: "vegan", c: "as as-kr", k: 450, p: 22, x: [[1.5, "cup", "kimchi jjigae with tofu"], [120, "g", "rice"]] },
    { n: "Sinigang fish soup & rice", d: "meat", c: "as as-ph", k: 440, p: 34, x: [[150, "g", "fish"], [1.5, "cup", "tamarind vegetable broth"], [100, "g", "rice"]] },
    { n: "Grilled chicken, roast veg & hummus", d: "meat", c: "ar ar-lb", k: 450, p: 42, x: [[150, "g", "chicken"], [200, "g", "roast vegetables"], [2, "tbsp", "hummus"]] },
    { n: "Palak paneer & roti", d: "veg", c: "in in-pj", k: 500, p: 22, x: [[1, "cup", "palak paneer"], [2, "pc", "roti"]] },
    { n: "Lentil soup, salad & pita", d: "vegan", c: "ar ar-lb ar-eg ar-em", k: 430, p: 20, x: [[1.5, "cup", "shorbat adas"], [0.5, "pc", "wholewheat pita"], [null, "", "big salad"]] },
    { n: "Baked fish, quinoa & salad", d: "meat", c: "we we-md", k: 450, p: 38, x: [[150, "g", "white fish"], [120, "g", "cooked quinoa"], [null, "", "salad"]] },
    { n: "Chana masala & brown rice", d: "vegan", c: "in in-pj", k: 480, p: 18, x: [[1, "cup", "chana masala"], [120, "g", "brown rice"]] },
    { n: "Egg curry & roti", d: "egg", c: "in in-hy in-bn in-kl", k: 470, p: 22, x: [[2, "egg", "eggs in curry"], [2, "pc", "roti"]] },
    { n: "Chicken noodle soup (pho style)", d: "meat", c: "as", k: 450, p: 36, x: [[130, "g", "chicken"], [80, "g", "rice noodles"], [null, "", "herbs, lime & bean sprouts"]] },
    { n: "Tofu & vegetable curry with rice", d: "vegan", c: "as as-th", k: 470, p: 22, x: [[150, "g", "tofu"], [1, "cup", "vegetable curry"], [100, "g", "rice"]] },
    { n: "Chicken kofta & tabbouleh", d: "meat", c: "ar ar-lb", k: 480, p: 36, x: [[150, "g", "chicken kofta"], [1, "cup", "tabbouleh"], [2, "tbsp", "yogurt dip"]] },
    { n: "Vegetable khichdi & curd", d: "veg", c: "in in-gj in-bn", k: 450, p: 18, x: [[1.5, "cup", "khichdi"], [150, "g", "curd"]] },
    { n: "Stuffed peppers with beans & cheese", d: "veg", c: "we we-mx we-md", k: 460, p: 20, x: [[2, "pc", "peppers"], [100, "g", "beans & rice"], [30, "g", "cheese"]] },
    { n: "Prawn stir-fry & noodles", d: "meat", c: "as as-cn as-th", k: 470, p: 32, x: [[150, "g", "prawns"], [70, "g", "noodles"], [150, "g", "vegetables"]] },
    { n: "Lean lamb & vegetable stew", d: "meat", c: "ar ar-em ar-ma", k: 500, p: 36, x: [[130, "g", "lean lamb"], [200, "g", "vegetables"], [80, "g", "rice"]] },
    { n: "Spanish omelette & salad", d: "egg", c: "we we-md", k: 440, p: 24, x: [[3, "egg", "eggs"], [120, "g", "potato & onion"], [null, "", "green salad"]] },
  ],
};
const SPLIT = { breakfast: 0.25, lunch: 0.35, snack: 0.1, dinner: 0.3 };
export const SLOT_LABEL = { breakfast: "Breakfast", lunch: "Lunch", snack: "Snack", dinner: "Dinner" };
const OK = { any: ["vegan", "veg", "egg", "meat"], egg: ["vegan", "veg", "egg"], veg: ["vegan", "veg"], vegan: ["vegan"] };
function boostText(diet, gap) {
  const g = per => Math.min(400, Math.max(100, Math.round(gap / per * 100 / 50) * 50));
  if (gap > 35) return diet === "vegan" ? `a soy or pea protein shake plus ${g(15)} g tofu` : `a protein shake plus ${g(10)} g Greek yogurt`;
  return diet === "vegan" ? `${g(15)} g tofu or tempeh (≈ +${Math.round(gap)} g)` : diet === "veg" ? `${g(10)} g Greek yogurt or ${g(18)} g paneer (≈ +${Math.round(gap)} g)` : `${g(10)} g Greek yogurt${diet === "any" ? ` or ${g(30)} g chicken breast` : " or 2 boiled eggs"} (≈ +${Math.round(gap)} g)`;
}

const m_region = (m, cuis) => { const t = m.c.split(" "), hit = t.find(c => c.includes("-") && cuis.includes(c)); return hit ? REGION_NAME[hit] : ""; };
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const hash = str => [...String(str)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

const fmtAmt = (a, u, f) => {
  if (a == null) return null;
  let v = a * f;
  v = u === "g" || u === "ml" ? Math.max(20, r10(v)) : u === "egg" || u === "scoop" || (u === "pc" && a >= 1) ? Math.max(1, Math.round(v)) : u === "cup" || u === "pc" ? Math.max(0.25, Math.round(v * 4) / 4) : Math.max(0.5, Math.round(v * 2) / 2);
  const n = Number.isInteger(v) ? String(v) : v === 0.25 ? "¼" : v === 0.5 ? "½" : v === 0.75 ? "¾" : String(v).replace(".25", "¼").replace(".5", "½").replace(".75", "¾");
  return u === "g" || u === "ml" ? `${n} ${u}` : u === "egg" || u === "pc" ? n : `${n} ${u}`;
};

export function mealPlan(h, n, uid = "") {
  const pool = {}, okD = OK[h.diet] || OK.any, ex = h.exclude || [], likes = h.likes || [], bud = h.budget || "balanced";
  const cuis = (h.cuisines && h.cuisines.length) ? h.cuisines : h.cuisine && h.cuisine !== "mixed" ? [h.cuisine] : [];
  const empty = [];
  for (const slot of Object.keys(M)) {
    const safe = M[slot].filter(m => okD.includes(m.d) && !hasAny(m, ex));   // exclusions are never relaxed
    const byB = bud === "budget" ? safe.filter(m => costOf(m) <= 2) : safe;
    const base = byB.length >= 2 ? byB : safe;
    const tagsOf = m => m.c.split(" "), parents = [...new Set(cuis.map(c => c.split("-")[0]))];
    const byC = cuis.length ? base.filter(m => tagsOf(m).some(c => cuis.includes(c))) : base;
    const byP = byC.length >= 3 ? byC : [...byC, ...base.filter(m => !byC.includes(m) && tagsOf(m).some(c => parents.includes(c)))];
    pool[slot] = byP.length >= 3 ? byP : byP.length ? [...byP, ...base.filter(m => !byP.includes(m)).slice(0, 3 - byP.length)] : base;
    if (!pool[slot].length) empty.push(slot);
  }
  const regs = cuis.filter(c => c.includes("-"));
  const score = m => (regs.length && m.c.split(" ").some(c => regs.includes(c)) ? 1.5 : 0) + (likes.length && hasAny(m, likes) ? 2 : 0) + (bud === "budget" ? (costOf(m) === 1 ? 1 : 0) : bud === "premium" ? (costOf(m) === 3 ? 1 : 0) : 0);
  const rand = rng(hash(uid) + (h.plan_seed || 1) * 7919), last = {}, days = [], hiP = n.protein * 4 / n.kcal > 0.2;
  let tries;
  for (let d = 0; d < 30; d++) {
    const meals = [];
    for (const slot of Object.keys(M)) {
      const P = pool[slot]; let pick; if (!P.length) continue;
      const one = () => { let x, t = 0; do { x = P[Math.floor(rand() * P.length)]; } while (t++ < 12 && P.length > 1 && (last[slot] || []).includes(x.n)); return x; };
      pick = one(); { const q = one(), sp = score(pick), sq = score(q); if (sq > sp || (sq === sp && hiP && q.p / q.k > pick.p / pick.k)) pick = q; }
      last[slot] = [...(last[slot] || []), pick.n].slice(-Math.min(4, P.length - 1));
      const want = n.kcal * SPLIT[slot], f = Math.max(0.6, Math.min(1.7, want / pick.k));
      meals.push({ slot, region: m_region(pick, cuis), cost: costOf(pick), liked: likes.length > 0 && hasAny(pick, likes), name: pick.n, kcal: r10(pick.k * f), p: Math.round(pick.p * f), parts: pick.x.map(([a, u, food]) => { const amt = fmtAmt(a, u, f); return amt ? `${amt} ${food}` : food; }) });
    }
    const kcal = meals.reduce((a, m) => a + m.kcal, 0), p = meals.reduce((a, m) => a + m.p, 0);
    const gap = n.protein - p, boost = gap > 10 ? `To reach ${n.protein} g protein, add ${boostText(h.diet, gap)}.` : "";
    days.push({ meals, kcal, p, boost, empty, few: Object.keys(M).filter(k => pool[k].length > 0 && pool[k].length <= 2) });
  }
  return days;
}

// Catch-up: when behind, spread what's left over the time left (max 350 ml a glass, at least 20 min apart).
export function waterCatchup(h, drunk, d = new Date()) {
  const target = h.water_ml || waterTarget(h), slots = waterSlots(h), nm = nowMin(h, d), w = toMin(h.wake);
  let s = toMin(h.sleep) - 60; if (s <= w) s += 1440;
  if (drunk >= target || nm < w || nm > s) return null;
  const k = slots.filter(x => x.min <= nm).length, sip = slots[0]?.ml || 250, expected = sip * k, behind = expected - drunk;
  if (behind <= sip) return null;
  const leftMin = s - nm, need = target - drunk, glasses = Math.max(1, Math.min(Math.ceil(need / 250), Math.max(1, Math.floor(leftMin / 20))));
  const gap = Math.max(20, Math.min(90, Math.floor(leftMin / glasses))), amt = Math.min(350, Math.ceil(need / glasses / 10) * 10);
  const at = m => { m = Math.round(m) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  return { behind, need, glasses, gap, amt, end: at(s), lastStretch: leftMin <= 90, plan: [...Array(glasses)].map((_, i) => ({ at: at(nm + 5 + i * gap), min: nm + 5 + i * gap, ml: amt })) };
}
// Daily record since the plan started: done / partial / missed.
export function waterHistory(h, days, todayKey, n = 30) {
  const out = [], start = String(h.created_at || h.plan_start || todayKey).slice(0, 10), by = Object.fromEntries(days.map(d => [d.day, d]));
  const t0 = new Date(todayKey + "T12:00:00");
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(t0); dt.setDate(dt.getDate() - i); const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    if (k < start) { out.push({ k, d: dt, st: "pre" }); continue; }
    const r = by[k], tg = r?.target_ml || h.water_ml || waterTarget(h), v = r?.water_ml || 0, pc = Math.min(1, v / tg);
    out.push({ k, d: dt, v, tg, pc, st: k === todayKey ? (pc >= 1 ? "done" : "today") : pc >= 1 ? "done" : pc >= .6 ? "part" : "miss" });
  }
  const past = out.filter(x => x.st !== "pre" && x.st !== "today");
  let streak = 0; for (let i = out.length - 1; i >= 0; i--) { const x = out[i]; if (x.st === "today") { if (x.pc >= 1) streak++; continue; } if (x.st === "done") streak++; else break; }
  const avg = past.length ? Math.round(past.reduce((a, x) => a + x.v, 0) / past.length) : 0;
  return { days: out, done: past.filter(x => x.st === "done").length, missed: past.filter(x => x.st === "miss").length, part: past.filter(x => x.st === "part").length, tracked: past.length, streak, avg };
}
