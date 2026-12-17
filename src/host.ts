import type sdk from "@adobe/ccweb-add-on-sdk-types/iframe-ui";
import type { DesignVideo } from "@magichourhq/editor-kit";

const PREMIUM_GUIDANCE =
  "This page contains Adobe Express Premium assets. Replace them, upgrade Adobe Express, or upload your own image file instead.";

function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string")
    return error.message;
  return "";
}

export function adobeHost(api: typeof sdk): DesignVideo.EditorHost {
  const key = "magic-hour-video-project-v1";
  const explainPremiumContent = async (): Promise<never> => {
    if (typeof api.app.showModalDialog === "function") {
      const dialog = await api.app
        .showModalDialog({
          variant: api.constants.Variant.error,
          title: "Adobe Express Premium content",
          description: PREMIUM_GUIDANCE,
          buttonLabels: { primary: "Close", secondary: "Upgrade" },
        })
        .catch(() => null);
      if (
        dialog?.buttonType === api.constants?.ButtonType?.secondary &&
        typeof api.app.startPremiumUpgradeIfFreeUser === "function"
      ) {
        const upgraded = await api.app.startPremiumUpgradeIfFreeUser().catch(() => {
          throw new Error(
            "Could not open Adobe Express upgrade. Replace Premium assets, upgrade in Adobe Express, or upload your own image file."
          );
        });
        if (upgraded)
          throw new Error("Adobe Express is upgraded. Choose Use current page to continue.");
      }
    }
    throw new Error(PREMIUM_GUIDANCE);
  };
  return {
    name: "Adobe Express",
    selectionLabel: "Use current page",
    store: {
      load: async () => {
        const value = await api.instance.clientStorage.getItem(key);
        return typeof value === "string" ? value : null;
      },
      save: async (id) => {
        if (id) await api.instance.clientStorage.setItem(key, id);
        else await api.instance.clientStorage.removeItem(key);
      },
    },
    async captureImage() {
      const exportAllowed = await api.app.document.exportAllowed().catch(() => {
        throw new Error(
          "Could not check this design\x27s export permission. Try again or upload your own image."
        );
      });
      if (!exportAllowed)
        throw new Error(
          "This design is not approved for export. Choose your own image file instead."
        );
      if (
        typeof api.app.document.getPagesMetadata === "function" &&
        typeof api.app.currentUser?.isPremiumUser === "function"
      ) {
        const pages = await api.app.document
          .getPagesMetadata({ range: api.constants.Range.currentPage })
          .catch(() => {
            throw new Error(
              "Could not check the current Adobe Express page. Try again or upload your own image."
            );
          });
        if (pages.length === 1 && pages[0].hasPremiumContent) {
          const premium = await api.app.currentUser.isPremiumUser().catch(() => {
            throw new Error(
              "Could not check your Adobe Express Premium access. Try again or upload your own image."
            );
          });
          if (!premium) await explainPremiumContent();
        }
      }
      const renditions = await api.app.document
        .createRenditions(
          { range: api.constants.Range.currentPage, format: api.constants.RenditionFormat.png },
          api.constants.RenditionIntent.export
        )
        .catch(async (error: unknown) => {
          if (errorMessage(error).includes("USER_NOT_ENTITLED_TO_PREMIUM_CONTENT"))
            return explainPremiumContent();
          throw new Error(
            "Could not export the current Adobe Express page. Try again or upload your own image."
          );
        });
      if (renditions.length !== 1 || !renditions[0].blob)
        throw new Error("Could not export the current Adobe Express page.");
      return { blob: renditions[0].blob, label: "Current Adobe Express page" };
    },
    async insertVideo(result) {
      await api.app.document.addVideo(result.blob, {
        title: "Magic Hour video",
        author: "Magic Hour",
      });
    },
  };
}
