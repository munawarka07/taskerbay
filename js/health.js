// TaskerBay Health: daily water, calories, protein and a 30-day meal plan.
// Everything here is a general estimate for healthy adults, not medical advice.

const ACT = { sedentary: [1.2, 0, "Mostly sitting"], light: [1.375, 0, "Light (walks, 1–3 workouts a week)"], moderate: [1.55, 250, "Moderate (3–5 workouts a week)"], active: [1.725, 500, "Active (6–7 workouts a week)"], athlete: [1.9, 750, "Very active (training twice a day / physical job)"] };
export const ACTIVITY = Object.fromEntries(Object.entries(ACT).map(([k, v]) => [k, v[2]]));
export const GOALS = { lose: "Lose weight", maintain: "Stay where I am", gain: "Build muscle / gain" };
export const DIETS = { any: "Everything", egg: "Vegetarian + eggs", veg: "Vegetarian", vegan: "Vegan" };
export const CUISINES = { mixed: "Mix of everything", in: "Indian", ar: "Arabic / Middle Eastern", we: "Western", as: "Asian" };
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
    { n: "Overnight oats with berries", d: "veg", c: "we", k: 430, p: 25, x: [[50, "g", "rolled oats"], [200, "g", "Greek yogurt"], [80, "g", "berries"], [1, "tsp", "honey"]] },
    { n: "Masala omelette & toast", d: "egg", c: "in", k: 420, p: 26, x: [[3, "egg", "eggs with onion, tomato & chilli"], [2, "slice", "wholegrain toast"], [1, "tsp", "oil"]] },
    { n: "Foul medames with pita", d: "vegan", c: "ar", k: 450, p: 20, x: [[200, "g", "fava beans"], [1, "tbsp", "olive oil & lemon"], [1, "pc", "wholewheat pita"], [null, "", "cucumber & tomato"]] },
    { n: "Moong dal chilla with paneer", d: "veg", c: "in", k: 440, p: 28, x: [[70, "g", "moong dal (soaked, ground)"], [60, "g", "paneer filling"], [2, "tbsp", "mint chutney"]] },
    { n: "Labneh, eggs & za'atar plate", d: "egg", c: "ar", k: 450, p: 26, x: [[80, "g", "labneh"], [2, "egg", "boiled eggs"], [1, "pc", "wholewheat pita"], [null, "", "cucumber, olives & za'atar"]] },
    { n: "Tofu scramble wrap", d: "vegan", c: "we", k: 430, p: 26, x: [[150, "g", "firm tofu"], [1, "pc", "wholewheat tortilla"], [50, "g", "spinach"], [0.25, "pc", "avocado"]] },
    { n: "Poha with peanuts & curd", d: "veg", c: "in", k: 420, p: 17, x: [[60, "g", "poha"], [20, "g", "peanuts"], [50, "g", "sprouts or peas"], [150, "g", "curd"]] },
    { n: "Shakshuka with feta", d: "egg", c: "ar", k: 400, p: 22, x: [[2, "egg", "eggs"], [200, "g", "tomato & pepper sauce"], [30, "g", "feta"], [1, "slice", "wholegrain bread"]] },
    { n: "Peanut butter banana smoothie", d: "vegan", c: "we", k: 450, p: 21, x: [[300, "ml", "soy milk"], [1, "pc", "banana"], [1, "tbsp", "peanut butter"], [30, "g", "oats"]] },
    { n: "Idli & sambar", d: "vegan", c: "in", k: 380, p: 14, x: [[3, "pc", "idli"], [1, "cup", "sambar"], [1, "tbsp", "coconut chutney"]] },
    { n: "Rice porridge with egg & greens", d: "egg", c: "as", k: 390, p: 20, x: [[200, "g", "rice porridge (congee)"], [1, "egg", "soft egg"], [80, "g", "bok choy or spinach"], [null, "", "ginger & spring onion"]] },
    { n: "Miso soup, tofu & rice", d: "vegan", c: "as", k: 380, p: 22, x: [[1, "cup", "miso soup"], [120, "g", "silken tofu"], [120, "g", "steamed rice"], [null, "", "seaweed & cucumber"]] },
    { n: "Chicken & cheese wholegrain sandwich", d: "meat", c: "we", k: 420, p: 32, x: [[2, "slice", "wholegrain bread"], [80, "g", "sliced chicken breast"], [20, "g", "cheese"], [null, "", "lettuce & tomato"]] },
  ],
  lunch: [
    { n: "Light chicken biryani & raita", d: "meat", c: "in", k: 600, p: 42, x: [[150, "g", "chicken"], [150, "g", "cooked basmati"], [1, "cup", "raita"], [null, "", "salad"]] },
    { n: "Chicken shawarma bowl", d: "meat", c: "ar", k: 580, p: 44, x: [[150, "g", "grilled chicken"], [150, "g", "rice"], [2, "tbsp", "hummus"], [null, "", "salad & pickles"]] },
    { n: "Rajma chawal", d: "veg", c: "in", k: 560, p: 22, x: [[1, "cup", "rajma curry"], [150, "g", "rice"], [100, "g", "curd"], [null, "", "salad"]] },
    { n: "Chickpea & quinoa salad", d: "veg", c: "ar we", k: 540, p: 22, x: [[120, "g", "chickpeas"], [150, "g", "cooked quinoa"], [30, "g", "feta"], [1, "tbsp", "olive oil & lemon"]] },
    { n: "Dal, sabzi & roti", d: "vegan", c: "in", k: 540, p: 24, x: [[1.5, "cup", "dal"], [2, "pc", "roti"], [1, "cup", "vegetable sabzi"], [null, "", "salad"]] },
    { n: "Salmon, sweet potato & greens", d: "meat", c: "we", k: 590, p: 38, x: [[150, "g", "salmon"], [200, "g", "sweet potato"], [100, "g", "broccoli"]] },
    { n: "Tofu stir-fry with brown rice", d: "vegan", c: "as", k: 520, p: 26, x: [[150, "g", "tofu"], [200, "g", "mixed vegetables"], [150, "g", "brown rice"], [1, "tbsp", "soy sauce"]] },
    { n: "Kerala fish curry & rice", d: "meat", c: "in", k: 560, p: 36, x: [[150, "g", "fish"], [150, "g", "rice"], [1, "cup", "vegetable thoran"]] },
    { n: "Mujaddara with yogurt", d: "veg", c: "ar", k: 560, p: 22, x: [[1.5, "cup", "lentils & rice"], [150, "g", "yogurt"], [null, "", "fattoush salad"]] },
    { n: "Chicken teriyaki rice bowl", d: "meat", c: "as", k: 580, p: 40, x: [[150, "g", "chicken"], [150, "g", "rice"], [150, "g", "vegetables"]] },
    { n: "Paneer tikka wrap", d: "veg", c: "in", k: 560, p: 28, x: [[100, "g", "paneer tikka"], [1, "pc", "wholewheat wrap"], [null, "", "onion & peppers"], [2, "tbsp", "mint yogurt"]] },
    { n: "Egg & vegetable fried rice", d: "egg", c: "as", k: 520, p: 22, x: [[2, "egg", "eggs"], [150, "g", "rice"], [150, "g", "vegetables"], [1, "tsp", "oil"]] },
    { n: "Black bean burrito bowl", d: "vegan", c: "we", k: 560, p: 20, x: [[150, "g", "black beans"], [150, "g", "rice"], [null, "", "salsa & corn"], [0.25, "pc", "avocado"]] },
    { n: "Falafel bowl with tahini", d: "vegan", c: "ar", k: 560, p: 20, x: [[5, "pc", "baked falafel"], [1, "pc", "wholewheat pita"], [1, "tbsp", "tahini"], [null, "", "tabbouleh"]] },
  ],
  snack: [
    { n: "Greek yogurt & almonds", d: "veg", c: "we ar", k: 210, p: 17, x: [[150, "g", "Greek yogurt"], [15, "g", "almonds"]] },
    { n: "Roasted chana", d: "vegan", c: "in", k: 160, p: 9, x: [[40, "g", "roasted chickpeas"]] },
    { n: "Apple & peanut butter", d: "vegan", c: "we", k: 190, p: 4, x: [[1, "pc", "apple"], [1, "tbsp", "peanut butter"]] },
    { n: "Hummus & carrot sticks", d: "vegan", c: "ar", k: 180, p: 6, x: [[60, "g", "hummus"], [150, "g", "carrots & cucumber"]] },
    { n: "Boiled eggs & cucumber", d: "egg", c: "we in", k: 160, p: 13, x: [[2, "egg", "boiled eggs"], [null, "", "cucumber"]] },
    { n: "Dates & almonds", d: "vegan", c: "ar", k: 200, p: 4, x: [[3, "pc", "dates"], [10, "pc", "almonds"]] },
    { n: "Edamame", d: "vegan", c: "as", k: 150, p: 13, x: [[120, "g", "edamame"]] },
    { n: "Buttermilk & sprouts chaat", d: "veg", c: "in", k: 170, p: 11, x: [[250, "ml", "buttermilk"], [80, "g", "sprouts chaat"]] },
    { n: "Laban & mixed nuts", d: "veg", c: "ar", k: 190, p: 10, x: [[250, "ml", "laban"], [10, "g", "mixed nuts"]] },
    { n: "Protein shake with milk", d: "veg", c: "we", k: 240, p: 32, x: [[1, "scoop", "whey protein"], [250, "ml", "milk"]] },
  ],
  dinner: [
    { n: "Grilled chicken, roast veg & hummus", d: "meat", c: "ar", k: 450, p: 42, x: [[150, "g", "chicken"], [200, "g", "roast vegetables"], [2, "tbsp", "hummus"]] },
    { n: "Palak paneer & roti", d: "veg", c: "in", k: 500, p: 22, x: [[1, "cup", "palak paneer"], [2, "pc", "roti"]] },
    { n: "Lentil soup, salad & pita", d: "vegan", c: "ar", k: 430, p: 20, x: [[1.5, "cup", "shorbat adas"], [0.5, "pc", "wholewheat pita"], [null, "", "big salad"]] },
    { n: "Baked fish, quinoa & salad", d: "meat", c: "we", k: 450, p: 38, x: [[150, "g", "white fish"], [120, "g", "cooked quinoa"], [null, "", "salad"]] },
    { n: "Chana masala & brown rice", d: "vegan", c: "in", k: 480, p: 18, x: [[1, "cup", "chana masala"], [120, "g", "brown rice"]] },
    { n: "Egg curry & roti", d: "egg", c: "in", k: 470, p: 22, x: [[2, "egg", "eggs in curry"], [2, "pc", "roti"]] },
    { n: "Chicken noodle soup (pho style)", d: "meat", c: "as", k: 450, p: 36, x: [[130, "g", "chicken"], [80, "g", "rice noodles"], [null, "", "herbs, lime & bean sprouts"]] },
    { n: "Tofu & vegetable curry with rice", d: "vegan", c: "as", k: 470, p: 22, x: [[150, "g", "tofu"], [1, "cup", "vegetable curry"], [100, "g", "rice"]] },
    { n: "Chicken kofta & tabbouleh", d: "meat", c: "ar", k: 480, p: 36, x: [[150, "g", "chicken kofta"], [1, "cup", "tabbouleh"], [2, "tbsp", "yogurt dip"]] },
    { n: "Vegetable khichdi & curd", d: "veg", c: "in", k: 450, p: 18, x: [[1.5, "cup", "khichdi"], [150, "g", "curd"]] },
    { n: "Stuffed peppers with beans & cheese", d: "veg", c: "we", k: 460, p: 20, x: [[2, "pc", "peppers"], [100, "g", "beans & rice"], [30, "g", "cheese"]] },
    { n: "Prawn stir-fry & noodles", d: "meat", c: "as", k: 470, p: 32, x: [[150, "g", "prawns"], [70, "g", "noodles"], [150, "g", "vegetables"]] },
    { n: "Lean lamb & vegetable stew", d: "meat", c: "ar", k: 500, p: 36, x: [[130, "g", "lean lamb"], [200, "g", "vegetables"], [80, "g", "rice"]] },
    { n: "Spanish omelette & salad", d: "egg", c: "we", k: 440, p: 24, x: [[3, "egg", "eggs"], [120, "g", "potato & onion"], [null, "", "green salad"]] },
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
    const byC = cuis.length ? base.filter(m => m.c.split(" ").some(c => cuis.includes(c))) : base;
    pool[slot] = byC.length >= 3 ? byC : byC.length ? [...byC, ...base.filter(m => !byC.includes(m)).slice(0, 3 - byC.length)] : base;
    if (!pool[slot].length) empty.push(slot);
  }
  const score = m => (likes.length && hasAny(m, likes) ? 2 : 0) + (bud === "budget" ? (costOf(m) === 1 ? 1 : 0) : bud === "premium" ? (costOf(m) === 3 ? 1 : 0) : 0);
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
      meals.push({ slot, cost: costOf(pick), liked: likes.length > 0 && hasAny(pick, likes), name: pick.n, kcal: r10(pick.k * f), p: Math.round(pick.p * f), parts: pick.x.map(([a, u, food]) => { const amt = fmtAmt(a, u, f); return amt ? `${amt} ${food}` : food; }) });
    }
    const kcal = meals.reduce((a, m) => a + m.kcal, 0), p = meals.reduce((a, m) => a + m.p, 0);
    const gap = n.protein - p, boost = gap > 10 ? `To reach ${n.protein} g protein, add ${boostText(h.diet, gap)}.` : "";
    days.push({ meals, kcal, p, boost, empty, few: Object.keys(M).filter(k => pool[k].length > 0 && pool[k].length <= 2) });
  }
  return days;
}
