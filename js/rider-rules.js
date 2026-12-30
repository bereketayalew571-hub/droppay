(function () {
  const openBtn = document.getElementById("openRiderRulesBtn");
  const closeBtn = document.getElementById("closeRiderRulesBtn");
  const modal = document.getElementById("riderRulesModal");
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