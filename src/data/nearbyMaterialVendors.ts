export type NearbyMaterialVendor = {
  id: string;
  name: string;
  contactName: string;
  phone: string;
  locality: string;
  areas: string[];
  specialties: string[];
  materials: string[];
};

/** Seed list of nearby material vendors (Pune). Replace with live vendor data when available. */
export const NEARBY_MATERIAL_VENDORS: NearbyMaterialVendor[] = [
  {
    id: 'shree-timber-baner',
    name: 'Shree Timber & Plywood',
    contactName: 'Ramesh Patil',
    phone: '+91 98765 43210',
    locality: 'Baner Road',
    areas: ['baner', 'balewadi', 'pashan', 'aundh'],
    specialties: ['plywood', 'boards'],
    materials: ['Plywood', 'HDHMR', 'MDF', 'Laminate'],
  },
  {
    id: 'om-hardware-balewadi',
    name: 'Om Hardware Mart',
    contactName: 'Suresh Jadhav',
    phone: '+91 98220 11844',
    locality: 'Balewadi High Street',
    areas: ['balewadi', 'baner', 'hinjewadi'],
    specialties: ['fittings', 'hardware'],
    materials: ['Hardware', 'Channels', 'Hinges'],
  },
  {
    id: 'colorworld-baner',
    name: 'ColorWorld Paints',
    contactName: 'Meena Kulkarni',
    phone: '+91 97654 00921',
    locality: 'Baner',
    areas: ['baner', 'aundh', 'pashan'],
    specialties: ['paint', 'finishes'],
    materials: ['Paint', 'Emulsion', 'Primer'],
  },
  {
    id: 'decowood-kothrud',
    name: 'DecoWood Supplies',
    contactName: 'Anil Deshmukh',
    phone: '+91 98812 55670',
    locality: 'Kothrud',
    areas: ['kothrud', 'karve nagar', 'warje', 'bavdhan'],
    specialties: ['plywood', 'laminate'],
    materials: ['Plywood', 'Laminate', 'Veneer'],
  },
  {
    id: 'metro-ply-hadapsar',
    name: 'Metro Ply & Boards',
    contactName: 'Priya Shah',
    phone: '+91 90110 22458',
    locality: 'Hadapsar',
    areas: ['hadapsar', 'magarpatta', 'kharadi', 'wagholi'],
    specialties: ['boards', 'plywood'],
    materials: ['Plywood', 'Block Board', 'Particle Board'],
  },
  {
    id: 'city-timber-camp',
    name: 'City Timber Depot',
    contactName: 'Vikram More',
    phone: '+91 98900 77123',
    locality: 'Camp',
    areas: ['camp', 'koregaon park', 'kalyani nagar', 'pune'],
    specialties: ['timber', 'plywood'],
    materials: ['Plywood', 'Hardwood', 'Hardware'],
  },
];

const normalize = (value: string) => value.trim().toLowerCase();

export function vendorsForProjectLocation(location: string | null | undefined, limit = 3): NearbyMaterialVendor[] {
  const haystack = normalize(location || '');
  if (!haystack) {
    return NEARBY_MATERIAL_VENDORS.slice(0, limit);
  }

  const ranked = NEARBY_MATERIAL_VENDORS
    .map((vendor) => {
      const areaHit = vendor.areas.some((area) => haystack.includes(area) || area.includes(haystack));
      const localityHit = haystack.includes(normalize(vendor.locality));
      return { vendor, score: (areaHit ? 2 : 0) + (localityHit ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score);

  const matched = ranked.filter((entry) => entry.score > 0).map((entry) => entry.vendor);
  if (matched.length >= limit) return matched.slice(0, limit);
  const fallback = NEARBY_MATERIAL_VENDORS.filter((vendor) => !matched.some((item) => item.id === vendor.id));
  return [...matched, ...fallback].slice(0, limit);
}
