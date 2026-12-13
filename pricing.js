// Prototype example rates. Edit this file to match the shop's real prices.
window.PRINT_SHOP_PRICING = {
  currency: "CNY",
  papers: [
    { id: "a4-70g", name: "A4 经济纸 · 70g", pricePerSheet: 0.07, size: "A4" },
    { id: "a4-standard", name: "A4 普通纸 · 80g", pricePerSheet: 0.08, size: "A4" },
    { id: "a4-premium", name: "A4 高白纸 · 100g", pricePerSheet: 0.15, size: "A4" },
    { id: "a4-120g", name: "A4 厚纸 · 120g", pricePerSheet: 0.2, size: "A4" },
    { id: "a4-160g", name: "A4 厚卡纸 · 160g", pricePerSheet: 0.28, size: "A4" },
    { id: "a4-200g", name: "A4 卡纸 · 200g", pricePerSheet: 0.38, size: "A4" },
    { id: "a4-color", name: "A4 彩色纸", pricePerSheet: 0.2, size: "A4" },
    { id: "a4-coated", name: "A4 铜版纸 · 128g", pricePerSheet: 0.48, size: "A4" },
    { id: "a4-coated-200g", name: "A4 铜版纸 · 200g", pricePerSheet: 0.72, size: "A4" },
    { id: "a4-photo", name: "A4 相片纸", pricePerSheet: 1.2, size: "A4" },
    { id: "a4-sticker", name: "A4 不干胶纸", pricePerSheet: 1.5, size: "A4" },
    { id: "a5-premium", name: "A5 高白纸 · 100g", pricePerSheet: 0.1, size: "A5" },
    { id: "a5-standard", name: "A5 普通纸 · 80g", pricePerSheet: 0.05, size: "A5" },
    { id: "b5-standard", name: "B5 普通纸 · 80g", pricePerSheet: 0.07, size: "B5" },
    { id: "b5-premium", name: "B5 高白纸 · 100g", pricePerSheet: 0.13, size: "B5" },
    { id: "b4-standard", name: "B4 普通纸 · 80g", pricePerSheet: 0.14, size: "B4" },
    { id: "a3-standard", name: "A3 普通纸 · 80g", pricePerSheet: 0.16, size: "A3" },
    { id: "a3-premium", name: "A3 高白纸 · 100g", pricePerSheet: 0.28, size: "A3" },
    { id: "a3-coated", name: "A3 铜版纸 · 128g", pricePerSheet: 0.9, size: "A3" },
    { id: "a3-coated-200g", name: "A3 铜版纸 · 200g", pricePerSheet: 1.35, size: "A3" }
  ],
  inks: [
    { id: "mono", name: "黑白", pricePerSide: 0.12 },
    { id: "color", name: "彩色", pricePerSide: 0.8 }
  ],
  supplies: [
    { id: "staple", name: "订书钉", unit: "份", pricePerUnit: 0.3 },
    { id: "cover", name: "封面纸", unit: "张", pricePerUnit: 0.5 },
    { id: "binding", name: "胶装", unit: "本", pricePerUnit: 4 },
    { id: "plastic-cover", name: "透明封皮", unit: "张", pricePerUnit: 0.6 }
  ]
};
