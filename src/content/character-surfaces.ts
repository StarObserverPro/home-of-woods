/** Character-scale surface identities. Cloth stays soft without making skin,
 * hair, boot leather and fittings share the same matte response. */
export const CHARACTER_SURFACES = {
  cloth:   { roughness: .91, metalness: 0, specular: .38, sheen: .24, sheenRoughness: .90, normal: .36, tile: .10, pattern: 'plain' },
  canvas:  { roughness: .96, metalness: 0, specular: .32, sheen: .20, sheenRoughness: .94, normal: .45, tile: .12, pattern: 'plain' },
  twill:   { roughness: .87, metalness: 0, specular: .42, sheen: .27, sheenRoughness: .87, normal: .43, tile: .10, pattern: 'twill' },
  wool:    { roughness: .98, metalness: 0, specular: .26, sheen: .43, sheenRoughness: .98, normal: .37, tile: .10, pattern: 'wool' },
  wax:     { roughness: .73, metalness: 0, specular: .58, sheen: .12, sheenRoughness: .84, normal: .28, tile: .12, pattern: 'plain' },
  leather: { roughness: .57, metalness: 0, specular: .68, sheen: .02, sheenRoughness: .90, normal: .19, tile: .08, pattern: 'leather' },
  skin:    { roughness: .61, metalness: 0, specular: .42, sheen: 0,   sheenRoughness: 1,   normal: 0,   tile: 1,   pattern: 'none' },
  hair:    { roughness: .43, metalness: 0, specular: .65, sheen: .08, sheenRoughness: .72, normal: 0,   tile: 1,   pattern: 'none' },
  horn:    { roughness: .48, metalness: 0, specular: .72, sheen: 0,   sheenRoughness: 1,   normal: 0,   tile: 1,   pattern: 'none' },
  // Effective oxidized/coated brass keeps a diffuse contribution in rooms that
  // have direct/hemisphere lighting but no reflection environment.
  brass:   { roughness: .45, metalness: .70, specular: 1, sheen: 0,   sheenRoughness: 1,   normal: 0,   tile: 1,   pattern: 'none' },
  rubber:  { roughness: .90, metalness: 0, specular: .28, sheen: 0,   sheenRoughness: 1,   normal: 0,   tile: 1,   pattern: 'none' },
} as const;

export type CharacterSurfaceKind = keyof typeof CHARACTER_SURFACES;
export const CHARACTER_SURFACE_TEXTURE_SIZE = 128;
export const CHARACTER_SURFACE_VERSION = 2;
