// Prototype example rates. Edit this file to match the shop's real prices.
window.PRINT_SHOP_PRICING = {
  currency: "CNY",
  papers: [
    { id: "a4-standard", name: "A4 普通纸 · 80g", pricePerSheet: 0.08, size: "A4" },
    { id: "a4-premium", name: "A4 高白纸 · 100g", pricePerSheet: 0.15, size: "A4" },
    { id: "a4-color", name: "A4 彩色纸", pricePerSheet: 0.2, size: "A4" },
    { id: "a4-coated", name: "A4 铜版纸", pricePerSheet: 0.48, size: "A4" },
    { id: "a4-photo", name: "A4 相片纸", pricePerSheet: 1.2, size: "A4" },
    { id: "a5-standard", name: "A5 普通纸 · 80g", pricePerSheet: 0.05, size: "A5" },
    { id: "a3-standard", name: "A3 普通纸 · 80g", pricePerSheet: 0.16, size: "A3" },
    { id: "a3-coated", name: "A3 铜版纸", pricePerSheet: 0.9, size: "A3" }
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
