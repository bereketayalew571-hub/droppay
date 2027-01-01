(function () {
  const openBtn = document.getElementById("openMerchantRulesBtn");
  const closeBtn = document.getElementById("closeMerchantRulesBtn");
  const modal = document.getElementById("merchantRulesModal");
  if (!openBtn || !closeBtn || !modal) return;

  let lastFocusedEl = null;

  function openModal() {
    lastFocusedEl = document.activeElement;
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");
    if (closeBtn && typeof closeBtn.focus === "function") {
      closeBtn.focus();
    }
  }

  function closeModal() {
    modal.style.display = "none";
    modal.setAttribute("aria-hidden", "true");
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
      lastFocusedEl.focus();
    }
    lastFocusedEl = null;
  }

  openBtn.addEventListener("click", openModal);
  closeBtn.addEventListener("click", closeModal);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      modal.style.display !== "none" &&
      getComputedStyle(modal).display !== "none"
    ) {
      closeModal();
    }
  });
})();