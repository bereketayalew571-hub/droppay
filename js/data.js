// Later this comes from Backend (Merchant uploads products, Admin sets deliveryFee)
const DEFAULT_CONFIG = {
  deliveryFee: 150,
  currency: "ETB",
  paymentAccount: {
    bankName: "CBE",
    accountName: "DropPay Marketplace",
    accountNumber: "1000123456789"
  }
};

// Load Admin config from localStorage if updated
const savedConfig = JSON.parse(localStorage.getItem("droppay_config") || "null");
window.DROPPAY_CONFIG = savedConfig
  ? { ...DEFAULT_CONFIG, ...savedConfig }
  : DEFAULT_CONFIG;

// Sample Merchant Accounts (for prototype; Backend will replace this with hashed passwords)
const DEFAULT_MERCHANTS = [
  {
    id: "merch_1",
    name: "Addis Style Store",
    email: "addis@droppay.com",
    password: "password123",
    phone: "0911223344"
  },
  {
    id: "merch_2",
    name: "Bahir Dar Shoes Hub",
    email: "shoes@droppay.com",
    password: "password123",
    phone: "0922334455"
  }
];

window.DROPPAY_MERCHANTS = JSON.parse(
  localStorage.getItem("droppay_merchants") || "null"
) || DEFAULT_MERCHANTS;

if (!localStorage.getItem("droppay_merchants")) {
  localStorage.setItem("droppay_merchants", JSON.stringify(DEFAULT_MERCHANTS));
}

// Default starter products (with merchantId and stock status)
const DEFAULT_PRODUCTS = [
  {
    id: "m1",
    merchantId: "merch_1",
    category: "men",
    name: "Classic Slim Shirt",
    brand: "Zara",
    price: 1850,
    sizes: ["S", "M", "L", "XL"],
    inStock: true,
    image: "https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=600&q=80"
  },
  {
    id: "m2",
    merchantId: "merch_1",
    category: "men",
    name: "Everyday Denim Jacket",
    brand: "Levi's",
    price: 3200,
    sizes: ["M", "L", "XL"],
    inStock: true,
    image: "https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=600&q=80"
  },
  {
    id: "w1",
    merchantId: "merch_1",
    category: "women",
    name: "Floral Midi Dress",
    brand: "H&M",
    price: 2400,
    sizes: ["XS", "S", "M", "L"],
    inStock: true,
    image: "https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=600&q=80"
  },
  {
    id: "w2",
    merchantId: "merch_1",
    category: "women",
    name: "Casual Blazer Set",
    brand: "Mango",
    price: 3900,
    sizes: ["S", "M", "L"],
    inStock: true,
    image: "https://images.unsplash.com/photo-1584273143981-41c073dfe8f8?auto=format&fit=crop&w=600&q=80"
  },
  {
    id: "s1",
    merchantId: "merch_2",
    category: "shoes",
    name: "White Street Sneakers",
    brand: "Nike",
    price: 4200,
    sizes: ["39", "40", "41", "42", "43"],
    inStock: true,
    image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=600&q=80"
  },
  {
    id: "s2",
    merchantId: "merch_2",
    category: "shoes",
    name: "Classic Leather Loafers",
    brand: "Clarks",
    price: 4800,
    sizes: ["40", "41", "42", "43", "44"],
    inStock: true,
    image: "https://images.unsplash.com/photo-1614252369475-531eba835eb1?auto=format&fit=crop&w=600&q=80"
  }
];

// Save defaults once, then always read live products from localStorage
if (!localStorage.getItem("droppay_products")) {
  localStorage.setItem("droppay_products", JSON.stringify(DEFAULT_PRODUCTS));
}

window.DROPPAY_PRODUCTS = JSON.parse(
  localStorage.getItem("droppay_products") || "[]"
);