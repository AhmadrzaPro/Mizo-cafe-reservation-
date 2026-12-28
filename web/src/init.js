import { byId } from "./dom.js";
import { pageParams } from "./state.js";
import { showLanding } from "./landing.js";
import { repaintFloor, startFloor } from "./floor3d/view.js";
import { loadManagerSession, openManager } from "./manager.js";
import { showSurveyPage, surveyToken } from "./reviews.js";
import { applyCafeProfile, fetchSettings, loadCafeProfile } from "./profile.js";

export async function initializeApp() {
  // A survey link needs neither the café's floor nor its settings.
  if (surveyToken) return showSurveyPage();
  const profile = await loadCafeProfile();
  if (!profile.configured || !profile.branches?.length) {
    // No café to book: the page introduces Cafiew to cafés instead.
    document.body.dataset.mode = "platform";
    byId("floorApp").hidden = true;
    // The sales page's "start free" links (/?new=1) open the new café's setup at once.
    if (pageParams.get("new") === "1") await openManager();
    await showLanding();
    return;
  }
  applyCafeProfile(profile);
  // The floor shows at once; the settings (party limit, a paused café) redraw it when they arrive.
  await Promise.all([fetchSettings(), startFloor()]);
  // Signed-in staff of this café get the floor editor's switch at once.
  await loadManagerSession();
  repaintFloor();
}
