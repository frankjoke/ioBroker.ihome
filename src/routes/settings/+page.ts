import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

// The old standalone Settings page lives in the Settings tool now.
export const load: PageLoad = () => {
  throw redirect(307, "/#/tool/settings?tab=connection");
};
