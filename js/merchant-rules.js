(function () {
  const openBtn = document.getElementById("openMerchantRulesBtn");
  const closeBtn = document.getElementById("closeMerchantRulesBtn");
  const modal = document.getElementById("merchantRulesModal");
  if (!openBtn || !closeBtn || !modal) return;

  function openModal() {
    modal.style.display = "flex";
  }

  function closeModal() {
    modal.style.display = "none";
  }

  openBtn.addEventListener("click", openModal);
  closeBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
})();