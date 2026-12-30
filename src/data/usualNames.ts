/**
 * What people call a place whose district has another name: Pattaya lies in
 * Bang Lamung, and Ko Tao in Ko Pha-ngan. Each is a circle, because our data
 * has no outline for them. Where two overlap, the one whose middle is nearer
 * for its size counts.
 */
export interface UsualName {
  regionId: string;
  /** As the list of cities has it in English. */
  name: string;
  latitude: number;
  longitude: number;
  /**
   * An island's must not reach a town on the mainland. Pattaya's holds Na
   * Kluea and Nong Prue on purpose: they are parts of the city.
   */
  km: number;
}

const place = (
  regionId: string, name: string, latitude: number, longitude: number,
  km: number
): UsualName => ({regionId, name, latitude, longitude, km});

export const USUAL_NAMES: UsualName[] = [
  place("pattaya_th", "Pattaya", 12.93, 100.885, 7),
  place("ko_lan_th", "Ko Lan", 12.917, 100.778, 3.5),
  place("ko_samet_th", "Ko Samet", 12.557, 101.454, 5),
  place("ko_mak_th", "Ko Mak", 11.818, 102.481, 5),
  // With Ko Nang Yuan.
  place("ko_tao_th", "Ko Tao", 10.092, 99.835, 6),
  place("koh_phayam_th", "Koh Phayam", 9.735, 98.405, 5),
  place("ko_yao_noi_th", "Ko Yao Noi", 8.116, 98.591, 6),
  place("ko_yao_yai_th", "Ko Yao Yai", 7.993, 98.584, 9),
  // With Ko Phi Phi Leh and its Maya Bay.
  place("ko_phi_phi_don_th", "Ko Phi Phi Don", 7.73, 98.768, 7),
  place("ko_ngai_th", "Ko Ngai", 7.417, 99.207, 3),
  place("ko_muk_th", "Ko Muk", 7.373, 99.296, 3),
  place("ko_kradan_th", "Ko Kradan", 7.314, 99.253, 3),
  place("ko_libong_th", "Ko Libong", 7.245, 99.395, 5),
  place("ko_adang_th", "Ko Adang", 6.54, 99.299, 4),
  place("ko_lipe_th", "Ko Lipe", 6.487, 99.301, 2.5),
];
