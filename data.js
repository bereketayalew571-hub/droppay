// Later this comes from Backend (Merchant uploads products, Admin sets deliveryFee)
const DEFAULT_CONFIG = {
  deliveryFee: 150,
  currency: "ETB",
  paymentAccount: {
    bankName: "CBE",
    accountName: "DropPay Marketplace",
    accountNumber: ""
  }
};

// Load Admin config from localStorage if updated
const savedConfig = JSON.parse(localStorage.getItem("droppay_config") || "null");
window.DROPPAY_CONFIG = savedConfig
  ? { ...DEFAULT_CONFIG, ...savedConfig }
  : DEFAULT_CONFIG;

// Clean production defaults (no hardcoded demo merchants)
const DEFAULT_MERCHANTS = [];
window.DROPPAY_MERCHANTS = JSON.parse(
  localStorage.getItem("droppay_merchants") || "null"
) || DEFAULT_MERCHANTS;

if (!localStorage.getItem("droppay_merchants")) {
  localStorage.setItem("droppay_merchants", JSON.stringify(DEFAULT_MERCHANTS));
}

// Clean production defaults (no hardcoded demo products)
const DEFAULT_PRODUCTS = [];

if (!localStorage.getItem("droppay_products")) {
  localStorage.setItem("droppay_products", JSON.stringify(DEFAULT_PRODUCTS));
}

window.DROPPAY_PRODUCTS = JSON.parse(
  localStorage.getItem("droppay_products") || "[]"
);