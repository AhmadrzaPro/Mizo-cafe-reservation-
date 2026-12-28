import { store } from "./state.js";

// Keep the page behind native dialogs completely still, including on iOS.
export function syncModalScrollLock() {
  const hasOpenDialog = Boolean(document.querySelector("dialog[open]"));
  if (hasOpenDialog && !store.modalScrollLocked) {
    store.modalScrollY = window.scrollY;
    document.body.style.top = `-${store.modalScrollY}px`;
    document.body.classList.add("modal-open");
    store.modalScrollLocked = true;
  } else if (!hasOpenDialog && store.modalScrollLocked) {
    document.body.classList.remove("modal-open");
    document.body.style.top = "";
    store.modalScrollLocked = false;
    window.scrollTo(0, store.modalScrollY);
  }
}

/** Closes a dialog from its close or back button, and reopens the one it goes back to. */
function closeFromButton(/** @type {MouseEvent} */ event) {
  const button = /** @type {HTMLElement | null} */ (
      /** @type {Element} */ (event.target).closest(".dialog-close")
    ),
    dialog = button?.closest("dialog");
  if (!button || !dialog) return;
  dialog.close();
  const back = /** @type {HTMLDialogElement | null} */ (
    button.dataset.backTo ? document.getElementById(button.dataset.backTo) : null
  );
  if (back && !back.open) back.showModal();
}

export function wireModal() {
  document.addEventListener("click", closeFromButton);
  new MutationObserver(syncModalScrollLock).observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ["open"],
  });
}
