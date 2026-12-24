/**
 * Comprehensive Tennis Warehouse (2023–2026) Racket & String Catalog.
 * Shared single source of truth for SQLite seeding (src/db.js),
 * BrowserStore (public/js/store.js), and the Add Racket quick-fill catalog (public/js/app.js).
 *
 * Every entry includes model year in model/notes where available so generations
 * (e.g. Speed MP 2026 vs 2024, Pure Drive 2025, Blade v9 2024) are clearly distinguished.
 */

export const CATALOG_VERSION = 2;

export const STRING_CATALOG = [
  // ==================== POLYESTER / CO-POLY ====================
  { brand: 'Luxilon', model: 'ALU Power 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Tour-benchmark crisp co-poly (classic flagship)' },
  { brand: 'Luxilon', model: 'ALU Power Rough 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Textured dent-profile version of ALU Power for added spin' },
  { brand: 'Luxilon', model: 'ALU Power 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.38, notes: 'Thinner 1.20mm gauge ALU Power for extra feel and snapback' },
  { brand: 'Luxilon', model: '4G 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.39, notes: 'High tension-maintenance firm tour co-poly' },
  { brand: 'Luxilon', model: 'Element 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.35, notes: 'Soft Multi-Mono co-poly for comfort and touch' },
  { brand: 'Luxilon', model: 'Eco Power 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.36, notes: '2023+ hexagonal 100% recycled PET co-poly' },

  { brand: 'Solinco', model: 'Mach-10 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.36, notes: '2025 release — 5-sided CloudFORM co-poly for power, comfort & spin' },
  { brand: 'Solinco', model: 'Mach-10 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.36, notes: '2025 release — 17g 5-sided CloudFORM co-poly' },
  { brand: 'Solinco', model: 'Hyper-G 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.37, notes: 'Square-shaped medium-firm spin co-poly' },
  { brand: 'Solinco', model: 'Hyper-G 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.37, notes: 'Square-shaped spin co-poly, 17 gauge (1.20mm)' },
  { brand: 'Solinco', model: 'Hyper-G Soft 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.36, notes: 'Softer, more arm-friendly square-shaped Hyper-G formula' },
  { brand: 'Solinco', model: 'Confidential 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: '4-sided crisp control co-poly with strong tension maintenance' },
  { brand: 'Solinco', model: 'Confidential 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.38, notes: 'Thinner 17g crisp control co-poly' },
  { brand: 'Solinco', model: 'Tour Bite 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Sharp 4-sided firm spin & control benchmark co-poly' },
  { brand: 'Solinco', model: 'Tour Bite 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.38, notes: 'Sharp 4-sided spin co-poly in 17g (1.20mm)' },

  { brand: 'Babolat', model: 'RPM Blast 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.38, notes: 'Octagonal slick-coated spin co-poly' },
  { brand: 'Babolat', model: 'RPM Blast 130', material: 'Polyester', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.38, notes: 'Durable 16g octagonal spin co-poly' },
  { brand: 'Babolat', model: 'RPM Rough 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.37, notes: 'Textured octagonal co-poly, slightly livelier than RPM Blast' },
  { brand: 'Babolat', model: 'RPM Hurricane 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.37, notes: 'Octagonal durable control co-poly (formerly Pro Hurricane Tour)' },

  { brand: 'Yonex', model: 'Poly Tour Pro 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Soft round co-poly with predictable control and comfort' },
  { brand: 'Yonex', model: 'Poly Tour Pro 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.38, notes: 'Thinner 1.20mm soft round co-poly for extra feel' },
  { brand: 'Yonex', model: 'Poly Tour Rev 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.37, notes: '8-sided Silicone Oil Infused (SIF) spin & comfort co-poly' },
  { brand: 'Yonex', model: 'Poly Tour Strike 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Firm round control co-poly with high tension stability' },
  { brand: 'Yonex', model: 'Poly Tour Fire 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Slick round SIF co-poly for crisp snapback and pace' },

  { brand: 'Head', model: 'Lynx Tour 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.38, notes: '6-edge co-poly for spin, durability, and control' },
  { brand: 'Head', model: 'Hawk Touch 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.38, notes: 'Crystal Core round co-poly for connected touch and control' },
  { brand: 'Head', model: 'Hawk Power 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.36, notes: '2023+ USA-made elastic co-poly for power and forgiving feel' },

  { brand: 'Tecnifibre', model: 'Razor Soft 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.36, notes: '2023+ PU-infused round tour co-poly (Medvedev/Swiatek line)' },
  { brand: 'Tecnifibre', model: 'Ice Code 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.37, notes: 'Smooth Thermocore co-poly for crisp pace and comfort' },

  { brand: 'Toroline', model: 'O-Toro 123', material: 'Polyester', gauge_mm: 1.23, gauge_label: '17', density_g_cm3: 1.36, notes: '2024 release — 6-sided high-spin co-poly developed with Steve Johnson' },
  { brand: 'Toroline', model: 'Wasabi 123', material: 'Polyester', gauge_mm: 1.23, gauge_label: '17', density_g_cm3: 1.37, notes: '4-sided square-shaped spin & pocketing co-poly' },
  { brand: 'Toroline', model: 'Enso Pro 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.36, notes: 'Smooth slick round co-poly for lively power and hybrid crosses' },

  { brand: 'ReString', model: 'Zero 123', material: 'Polyester', gauge_mm: 1.23, gauge_label: '17', density_g_cm3: 1.36, notes: '2023+ 6-sided ultra-slick co-poly for extreme snapback & tension retention' },
  { brand: 'ReString', model: 'Sync 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.37, notes: '2024 release — smooth round control co-poly with high tension stability' },

  { brand: 'Grapplesnake', model: 'Tour M8 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.37, notes: '8-sided balanced spin, comfort, and pocketing co-poly' },
  { brand: 'Volkl', model: 'Cyclone 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.37, notes: 'Gear-shaped 10-sided high-value spin co-poly' },

  // ==================== NATURAL GUT ====================
  { brand: 'Babolat', model: 'VS Touch 130', material: 'Natural Gut', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.30, notes: 'Flagship natural gut for unmatched power, feel, and tension retention' },
  { brand: 'Wilson', model: 'Natural Gut 130', material: 'Natural Gut', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.30, notes: 'Premium tour natural gut for comfort and crisp response' },

  // ==================== MULTIFILAMENT ====================
  { brand: 'Tecnifibre', model: 'X-One Biphase 130', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Elite PU400 + H2C multifilament closest to natural gut feel' },
  { brand: 'Tecnifibre', model: 'X-One Biphase 124', material: 'Multifilament', gauge_mm: 1.24, gauge_label: '17', density_g_cm3: 1.14, notes: '17g elite multifilament for lively pop and deep pocketing' },
  { brand: 'Tecnifibre', model: 'NRG2 132', material: 'Multifilament', gauge_mm: 1.32, gauge_label: '16', density_g_cm3: 1.14, notes: 'Plush power multifilament with silicone-lubricated fibers' },
  { brand: 'Tecnifibre', model: 'Triax 128', material: 'Multifilament', gauge_mm: 1.28, gauge_label: '16', density_g_cm3: 1.22, notes: 'Co-poly/nylon hybrid multifilament for extra control and durability' },
  { brand: 'Wilson', model: 'NXT 130', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Arm-friendly comfort multifilament with Xycro microfibers' },
  { brand: 'Head', model: 'Velocity MLT 130', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Low-friction control multifilament with good spin and value' },
  { brand: 'Head', model: 'Velocity MLT 125', material: 'Multifilament', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.14, notes: '17g low-friction multifilament for comfort and snapback' },
  { brand: 'Babolat', model: 'Xcel 130', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Plush polyamide/PU comfort multifilament' },
  { brand: 'Tennis Warehouse', model: 'M1 Multi 16', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: '1,000+ microfiber plush arm-friendly multifilament (16g)' },
  { brand: 'Tennis Warehouse', model: 'M1 Multi 17', material: 'Multifilament', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.14, notes: '1,000+ microfiber plush arm-friendly multifilament (17g)' },

  // ==================== SYNTHETIC GUT & OTHER ====================
  { brand: 'Prince', model: 'Synthetic Gut w/ Duraflex 130', material: 'Synthetic Gut', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Classic all-around solid-core nylon synthetic gut' },
  { brand: 'Wilson', model: 'Sensation 130', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Value-oriented arm-friendly nylon multifilament' },
  { brand: 'Ashaway', model: 'MonoGut ZX 127', material: 'Zyex', gauge_mm: 1.27, gauge_label: '16', density_g_cm3: 1.30, notes: '100% Zyex monofilament for soft elastic power and spin' },
];

/**
 * Recent Tennis Warehouse (2023–2026) Racket Models Catalog.
 * Used for 1-click Quick-Fill in "Add Racket" (grouped by brand) with model years
 * clearly specified in both model name and description notes.
 */
export const RACKET_CATALOG = [
  // ==================== BABOLAT ====================
  { brand: 'Babolat', model: 'Pure Aero 98 (2026)', year: 2026, head_size_sqin: 98, mains_count: 16, crosses_count: 20, aspect_ratio: 1.33, notes: '2026 Gen — 98 in², 16x20, spin-control tour frame' },
  { brand: 'Babolat', model: 'Pure Aero 100 (2026)', year: 2026, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2026 Gen — 100 in², 16x19, aerodynamic spin frame' },
  { brand: 'Babolat', model: 'Pure Aero Plus (2026)', year: 2026, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2026 Gen — 100 in², 16x19, extended 27.5 in length' },
  { brand: 'Babolat', model: 'Pure Drive 100 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen (11th Gen) — 100 in², 16x19, NF2-Tech 2.0 power frame' },
  { brand: 'Babolat', model: 'Pure Drive 98 (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 20, aspect_ratio: 1.33, notes: '2025 Gen — 98 in², 16x20, precision power frame' },
  { brand: 'Babolat', model: 'Pure Drive Plus (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen — 100 in², 16x19, extended 27.5 in length' },
  { brand: 'Babolat', model: 'Pure Strike 98 16x19 (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen (4th Gen) — 98 in², 16x19, NF2-Tech control frame' },
  { brand: 'Babolat', model: 'Pure Strike 98 18x20 (2024)', year: 2024, head_size_sqin: 98, mains_count: 18, crosses_count: 20, aspect_ratio: 1.33, notes: '2024 Gen (4th Gen) — 98 in², 18x20, dense precision control frame' },
  { brand: 'Babolat', model: 'Pure Strike 100 (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen (4th Gen) — 100 in², 16x19, forgiving control frame' },
  { brand: 'Babolat', model: 'Pure Strike 97 (2024)', year: 2024, head_size_sqin: 97, mains_count: 16, crosses_count: 20, aspect_ratio: 1.34, notes: '2024 Gen — 97 in², 16x20, classic thin-beam player\'s frame' },

  // ==================== HEAD ====================
  { brand: 'Head', model: 'Speed MP (2026)', year: 2026, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2026 Gen — 100 in², 16x19, 300g unstrung, 23mm beam, Hy-Bor / Auxetic 2.0' },
  { brand: 'Head', model: 'Speed Pro (2026)', year: 2026, head_size_sqin: 100, mains_count: 18, crosses_count: 20, aspect_ratio: 1.33, notes: '2026 Gen — 100 in², 18x20, 310g unstrung, Hy-Bor / Auxetic 2.0' },
  { brand: 'Head', model: 'Speed Tour 97 (2026)', year: 2026, head_size_sqin: 97, mains_count: 16, crosses_count: 19, aspect_ratio: 1.34, notes: '2026 Gen — compact 97 in², 16x19, new Tour head size for 2026' },
  { brand: 'Head', model: 'Speed Team (2026)', year: 2026, head_size_sqin: 105, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2026 Gen — 105 in², 16x19, lighter forgiving Speed frame' },
  { brand: 'Head', model: 'Gravity Pro (2025)', year: 2025, head_size_sqin: 100, mains_count: 18, crosses_count: 20, aspect_ratio: 1.31, notes: '2025 Gen — 100 in², 18x20, Auxetic 2.0, 20mm thin beam' },
  { brand: 'Head', model: 'Gravity Tour 98 (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen — redesigned 98 in², 16x19, Auxetic 2.0' },
  { brand: 'Head', model: 'Gravity MP (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 20, aspect_ratio: 1.31, notes: '2025 Gen — 100 in², 16x20, 295g unstrung, Auxetic 2.0' },
  { brand: 'Head', model: 'Gravity Team (2025)', year: 2025, head_size_sqin: 104, mains_count: 16, crosses_count: 20, aspect_ratio: 1.31, notes: '2025 Gen — 104 in², 16x20, Auxetic 2.0' },
  { brand: 'Head', model: 'Radical Pro (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.34, notes: '2025 Gen — 98 in², 16x19, Auxetic 2.0, tour control frame' },
  { brand: 'Head', model: 'Radical MP (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.34, notes: '2025 Gen — 98 in², 16x19, 300g unstrung, Auxetic 2.0' },
  { brand: 'Head', model: 'Radical Tour 18x20 (2025)', year: 2025, head_size_sqin: 98, mains_count: 18, crosses_count: 20, aspect_ratio: 1.34, notes: '2025 Gen — TW Exclusive 98 in², classic 18x20 pattern' },
  { brand: 'Head', model: 'Radical Team (2025)', year: 2025, head_size_sqin: 102, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen — 102 in², 16x19, 280g unstrung, Auxetic 2.0' },
  { brand: 'Head', model: 'Radical Team 700 (2023)', year: 2023, head_size_sqin: 102, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2023 Gen — CPI 700, 102 in², 16x19, 280g unstrung, 22/25/23mm beam, Auxetic' },
  { brand: 'Head', model: 'Extreme Pro (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen — 98 in², 16x19, Auxetic 2.0 spin frame (formerly Tour)' },
  { brand: 'Head', model: 'Extreme MP (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2024 Gen — 100 in², 16x19, 300g unstrung, Auxetic 2.0' },
  { brand: 'Head', model: 'Boom Pro (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2024 Gen — 98 in², 16x19, Auxetic 2.0, morph beam' },
  { brand: 'Head', model: 'Boom MP (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.31, notes: '2024 Gen — 100 in², 16x19, 295g unstrung, Auxetic 2.0' },
  { brand: 'Head', model: 'Prestige Pro (2023)', year: 2023, head_size_sqin: 98, mains_count: 18, crosses_count: 20, aspect_ratio: 1.34, notes: '2023 Gen — 98 in², 18x20, Auxetic 2.0 classic player\'s frame' },
  { brand: 'Head', model: 'Prestige MP (2023)', year: 2023, head_size_sqin: 99, mains_count: 18, crosses_count: 19, aspect_ratio: 1.34, notes: '2023 Gen — 99 in², 18x19, Auxetic 2.0' },
  { brand: 'Head', model: 'Prestige Tour (2023)', year: 2023, head_size_sqin: 95, mains_count: 16, crosses_count: 19, aspect_ratio: 1.35, notes: '2023 Gen — 95 in², 16x19, Auxetic 2.0' },

  // ==================== WILSON ====================
  { brand: 'Wilson', model: 'Ultra 100 v5 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen (v5) — 100 in², 16x19, SI3D power frame' },
  { brand: 'Wilson', model: 'Ultra 99 Pro v5 (2025)', year: 2025, head_size_sqin: 99, mains_count: 16, crosses_count: 18, aspect_ratio: 1.33, notes: '2025 Gen (v5) — 99 in², 16x18, open-pattern pro power frame' },
  { brand: 'Wilson', model: 'Ultra 100L v5 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen (v5) — 100 in², 16x19, lighter maneuverable Ultra' },
  { brand: 'Wilson', model: 'Clash 100 v3 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen (v3) — 100 in², 16x19, SI3D arm-friendly flex frame' },
  { brand: 'Wilson', model: 'Clash 100 Pro v3 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 20, aspect_ratio: 1.32, notes: '2025 Gen (v3) — 100 in², 16x20, heavier stability Clash' },
  { brand: 'Wilson', model: 'Clash 100L v3 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen (v3) — 100 in², 16x19, lightweight flexible Clash' },
  { brand: 'Wilson', model: 'Blade 98 16x19 v9 (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen (v9) — 98 in², 16x19, StableFeel control frame' },
  { brand: 'Wilson', model: 'Blade 98 18x20 v9 (2024)', year: 2024, head_size_sqin: 98, mains_count: 18, crosses_count: 20, aspect_ratio: 1.33, notes: '2024 Gen (v9) — 98 in², 18x20, dense tour control frame' },
  { brand: 'Wilson', model: 'Blade 100 v9 (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen (v9) — 100 in², 16x19, 300g unstrung, StableFeel' },
  { brand: 'Wilson', model: 'RF 01 Pro (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen — 98 in², 16x19, 320g unstrung, SABR frame design' },
  { brand: 'Wilson', model: 'RF 01 (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen — 98 in², 16x19, 300g unstrung, SABR frame design' },
  { brand: 'Wilson', model: 'Pro Staff 97 v14 (2023)', year: 2023, head_size_sqin: 97, mains_count: 16, crosses_count: 19, aspect_ratio: 1.34, notes: '2023 Gen (v14) — 97 in², 16x19, 315g unstrung, Paradigm Bending' },
  { brand: 'Wilson', model: 'Pro Staff X v14 (2023)', year: 2023, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2023 Gen (v14) — 100 in², 16x19, 315g unstrung' },
  { brand: 'Wilson', model: 'Shift 99 v1 (2023)', year: 2023, head_size_sqin: 99, mains_count: 16, crosses_count: 20, aspect_ratio: 1.33, notes: '2023 Gen (v1) — 99 in², 16x20, 300g unstrung, ARC 3D lateral flex' },
  { brand: 'Wilson', model: 'Shift 99 Pro v1 (2023)', year: 2023, head_size_sqin: 99, mains_count: 18, crosses_count: 20, aspect_ratio: 1.33, notes: '2023 Gen (v1) — 99 in², 18x20, 315g unstrung, ARC 3D' },

  // ==================== YONEX ====================
  { brand: 'Yonex', model: 'VCORE 98 (2026)', year: 2026, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2026 Gen (8th Gen) — 98 in², 16x19, 305g unstrung, Isometric spin frame' },
  { brand: 'Yonex', model: 'VCORE 100 (2026)', year: 2026, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.31, notes: '2026 Gen (8th Gen) — 100 in², 16x19, 300g unstrung, Isometric spin frame' },
  { brand: 'Yonex', model: 'EZONE 98 (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen (8th Gen) — 98 in², 16x19, 305g unstrung, 2G-Namd Speed / Minolon' },
  { brand: 'Yonex', model: 'EZONE 100 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.31, notes: '2025 Gen (8th Gen) — 100 in², 16x19, 300g unstrung, 2G-Namd Speed / Minolon' },
  { brand: 'Yonex', model: 'Percept 97 (2023)', year: 2023, head_size_sqin: 97, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2023 Gen — 97 in², 16x19, 310g unstrung, Servo Filter control frame' },
  { brand: 'Yonex', model: 'Percept 97D (2023)', year: 2023, head_size_sqin: 97, mains_count: 18, crosses_count: 20, aspect_ratio: 1.33, notes: '2023 Gen — 97 in², 18x20, 320g unstrung, dense control frame' },
  { brand: 'Yonex', model: 'Percept 100 (2023)', year: 2023, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2023 Gen — 100 in², 16x19, 300g unstrung, Servo Filter' },
  { brand: 'Yonex', model: 'Percept 100D (2023)', year: 2023, head_size_sqin: 100, mains_count: 18, crosses_count: 19, aspect_ratio: 1.32, notes: '2023 Gen — 100 in², 18x19, 305g unstrung, Servo Filter' },

  // ==================== TECNIFIBRE ====================
  { brand: 'Tecnifibre', model: 'TFight 305S (2025)', year: 2025, head_size_sqin: 98, mains_count: 18, crosses_count: 19, aspect_ratio: 1.33, notes: '2025 Gen — 98 in², 18x19, 305g unstrung, RS Section + ISOFlex' },
  { brand: 'Tecnifibre', model: 'TFight 300S (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2025 Gen — 98 in², 16x19, 300g unstrung, RS Section + ISOFlex' },
  { brand: 'Tecnifibre', model: 'TF-X1 300 v2 (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2024 Gen (v2) — 100 in², 16x19, 300g unstrung, X-Damp power frame' },
  { brand: 'Tecnifibre', model: 'TF-X1 305 v2 (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen (v2) — 98 in², 16x19, 305g unstrung, X-Damp' },

  // ==================== DUNLOP ====================
  { brand: 'Dunlop', model: 'FX 500 (2026)', year: 2026, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2026 Gen — 100 in², 16x19, 300g unstrung, power frame' },
  { brand: 'Dunlop', model: 'FX 500 Tour (2026)', year: 2026, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2026 Gen — 98 in², 16x19, 305g unstrung, precision power frame' },
  { brand: 'Dunlop', model: 'SX 300 (2025)', year: 2025, head_size_sqin: 100, mains_count: 16, crosses_count: 19, aspect_ratio: 1.32, notes: '2025 Gen — 100 in², 16x19, 300g unstrung, Spin Boost XT / Vibroshield' },
  { brand: 'Dunlop', model: 'SX 300 Tour (2025)', year: 2025, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2025 Gen — 98 in², 16x19, 305g unstrung, Spin Boost XT' },
  { brand: 'Dunlop', model: 'CX 200 (2024)', year: 2024, head_size_sqin: 98, mains_count: 16, crosses_count: 19, aspect_ratio: 1.33, notes: '2024 Gen — 98 in², 16x19, 305g unstrung, Powergrid Stringtech+' },
  { brand: 'Dunlop', model: 'CX 200 Tour 18x20 (2024)', year: 2024, head_size_sqin: 95, mains_count: 18, crosses_count: 20, aspect_ratio: 1.34, notes: '2024 Gen — 95 in², 18x20, 315g unstrung, box-beam control frame' },

  // ==================== PRINCE ====================
  { brand: 'Prince', model: 'Phantom 100X 305g (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 18, aspect_ratio: 1.33, notes: '2024 Gen — 100 in², 16x18, 305g unstrung, ultra-thin plush beam' },
  { brand: 'Prince', model: 'Phantom 100P (2024)', year: 2024, head_size_sqin: 100, mains_count: 16, crosses_count: 18, aspect_ratio: 1.33, notes: '2024 Gen — 100 in², 16x18, 310g unstrung, TeXtreme + Zylon' },
  { brand: 'Prince', model: 'Phantom 107G (2024)', year: 2024, head_size_sqin: 107, mains_count: 16, crosses_count: 19, aspect_ratio: 1.31, notes: '2024 Gen — 107 in², 16x19, classic crossbar oversize control frame' },

  // ==================== PROKENNEX ====================
  { brand: 'ProKennex', model: 'Kinetic Pro 5G Classic', year: 1999, head_size_sqin: 100, mains_count: 16, crosses_count: 20, aspect_ratio: 1.33, notes: 'Classic Heritage (1999+) — 100 in², 16x20, 315g unstrung (332g strung), 22mm beam, RA 65, Kinetic System arm-friendly frame' },
];
