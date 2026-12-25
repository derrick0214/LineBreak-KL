/** Kelana Jaya line stations, spelled as in the notices. The first is KJ01, and so on to KJ37. */
export const KJ_STATIONS = [
  "Gombak", "Taman Melati", "Wangsa Maju", "Sri Rampai", "Setiawangsa", "Jelatek", "Dato' Keramat", "Damai", "Ampang Park",
  "KLCC", "Kampung Baru", "Dang Wangi", "Masjid Jamek", "Pasar Seni", "KL Sentral", "Bangsar", "Abdullah Hukum", "Kerinchi",
  "Universiti", "Taman Jaya", "Asia Jaya", "Taman Paramount", "Taman Bahagia", "Kelana Jaya", "Lembah Subang", "Ara Damansara",
  "Glenmarie", "Subang Jaya", "SS 15", "SS 18", "USJ 7", "Taipan", "Wawasan", "USJ 21", "Alam Megah", "Subang Alam", "Putra Heights",
] as const;

export type KjStation = (typeof KJ_STATIONS)[number];

export const platformOf = (name: KjStation): string => `KJ${String(KJ_STATIONS.indexOf(name) + 1).padStart(2, "0")}`;
