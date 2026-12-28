// «QR و بنر رزرو» in the panel: the poster, story and QR code of the branch on screen, to download
// or hand to another app. The drawing is share-art.js.
import { adminDialog, shareDialog } from "./dialogs.js";
import { byId } from "./dom.js";
import { cafePhoto } from "./floor3d/view.js";
import { activeBranchProfile, bookingPath } from "./profile.js";
import { SIZES, drawArt } from "./share-art.js";
import { store } from "./state.js";

/** @typedef {import("./share-art.js").Design} Design */
const HINTS = {
  poster: "اندازه‌ی A4 و آماده‌ی چاپ؛ برای ویترین، در ورودی یا روی میزها.",
  story:
    "برای استوری اینستاگرام: استیکر Link را روی دکمه‌ی «رزرو میز» بگذارید و لینک زیر را در آن بچسبانید.",
  qr: "فقط کد، برای منو، کارت ویزیت یا طراحی خودتان.",
};
const FILES = { poster: "poster-a4", story: "story", qr: "qr" };
/** @type {Design} */
let design = "poster";
/** @type {"light" | "dark"} */
let theme = "light";
/** The café's picture for each design, taken once each time the dialog opens. */
const photos = /** @type {Map<Design, HTMLCanvasElement | null>} */ (new Map());

const branch = () => activeBranchProfile(),
  link = () => location.origin + bookingPath(store.cafeProfile, branch()),
  // The internal address: it keeps working when the owner changes the link's names, so a printed
  // code never dies.
  qrLink = () => `${location.origin}/${store.cafeProfile.cafe.slug}/${branch().slug}`;

let drawing = 0;
async function draw() {
  const id = ++drawing;
  for (const [box, value] of /** @type {const} */ ([
    ["shareDesigns", design],
    ["shareThemes", theme],
  ]))
    byId(box)
      .querySelectorAll("button")
      .forEach((button) => {
        const on = button.value === value;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
      });
  byId("shareThemes").hidden = byId("shareHeadlineField").hidden = design === "qr";
  byId("shareHint").textContent = HINTS[design];
  const { w, photo } = SIZES[design];
  // Not kept while the 3D café is still loading, so the next drawing tries again.
  if (photo && !photos.get(design)) photos.set(design, cafePhoto(w, photo));
  const fresh = document.createElement("canvas");
  await drawArt(fresh, {
    design,
    theme,
    cafe: store.cafeProfile.cafe.name,
    place: [branch().name, branch().city].filter(Boolean).join("، "),
    headline: byId("shareHeadline").value.trim() || byId("shareHeadline").placeholder,
    link: link().replace(/^https?:\/\//, ""),
    qrLink: qrLink(),
    photo: photos.get(design) || null,
  });
  // Something was changed meanwhile: its own drawing shows.
  if (id !== drawing) return;
  const canvas = byId("shareCanvas");
  canvas.width = fresh.width;
  canvas.height = fresh.height;
  canvas.getContext("2d")?.drawImage(fresh, 0, 0);
  canvas.dataset.design = design;
  canvas.dataset.link = qrLink();
}

/** The picture on screen as a file. @returns {Promise<File>} */
async function file() {
  await draw();
  const blob = await new Promise((resolve) => byId("shareCanvas").toBlob(resolve, "image/png"));
  if (!blob) throw new Error("no_image");
  return new File([blob], `cafiew-${branch().link || branch().slug}-${FILES[design]}.png`, {
    type: "image/png",
  });
}
/** @param {string} text */
const status = (text) => (byId("shareStatus").textContent = text);
/** @param {() => Promise<void>} work */
const attempt = async (work) => {
  status("");
  try {
    await work();
  } catch (error) {
    // Closing the phone's share sheet is not a failure.
    if (/** @type {Error} */ (error).name !== "AbortError")
      status("ساختن تصویر انجام نشد؛ دوباره تلاش کنید.");
  }
};

function open() {
  adminDialog.close();
  photos.clear();
  status("");
  byId("shareBranch").textContent = `${store.cafeProfile.cafe.name} · ${branch().name}`;
  byId("shareLink").textContent = link();
  shareDialog.showModal();
  attempt(draw);
}

export function wireShare() {
  byId("openShare").onclick = open;
  byId("shareDesigns").onclick = (event) => {
    const button = /** @type {Element} */ (event.target).closest("button");
    if (!button) return;
    design = /** @type {Design} */ (button.value);
    attempt(draw);
  };
  byId("shareThemes").onclick = (event) => {
    const button = /** @type {Element} */ (event.target).closest("button");
    if (!button) return;
    theme = /** @type {"light" | "dark"} */ (button.value);
    attempt(draw);
  };
  byId("shareHeadline").oninput = () => attempt(draw);
  byId("shareCopy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(link());
      status("لینک کپی شد ✓");
    } catch {
      window.prompt("لینک رزرو را کپی کنید:", link());
    }
  };
  byId("shareDownload").onclick = () =>
    attempt(async () => {
      const picture = await file(),
        url = URL.createObjectURL(picture),
        anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = picture.name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      status("تصویر دانلود شد ✓");
    });
  const send = byId("shareSend"),
    probe = new File([""], "a.png", { type: "image/png" });
  // Phones hand the picture straight to Instagram or a messenger.
  send.hidden = !navigator.canShare?.({ files: [probe] });
  send.onclick = () =>
    attempt(async () => {
      await navigator.share({ files: [await file()] });
    });
}
