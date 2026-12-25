/** For people without a notice at hand. We wrote it ourselves, it is not an official text. The turn-back stations follow the notices of 26 November. */
import type { NoticeReading } from "./notice";

export const EXAMPLE_NOTICE = "Laluan Kelana Jaya: Tren dari Gombak berpatah balik di stesen Lembah Subang. Tren dari Putra Heights berpatah balik di stesen Subang Jaya. Bas perantara disediakan antara dua stesen ini.";

/** ILMU's real answer to it (ilmu-glm-5.3, 2026-12-25), unchanged. Saved, because asking takes more than 10 seconds. */
export const EXAMPLE_READING: NoticeReading = {
  status: "split",
  status_quote: "Tren dari Gombak berpatah balik di stesen Lembah Subang. Tren dari Putra Heights berpatah balik di stesen Subang Jaya.",
  from_gombak: "Lembah Subang",
  from_gombak_quote: "Tren dari Gombak berpatah balik di stesen Lembah Subang.",
  from_putra: "Subang Jaya",
  from_putra_quote: "Tren dari Putra Heights berpatah balik di stesen Subang Jaya.",
  bus: {
    from: "Lembah Subang",
    to: "Subang Jaya"
  },
  bus_quote: "Bas perantara disediakan antara dua stesen ini.",
  unsure: null
};

export const EXAMPLE_READ_ON = "25 December 2026";
