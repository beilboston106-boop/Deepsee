interface ExplorerNote {
  habitat: string;
  trait: string;
  source?: string;
}

export const EXPLORER_NOTES: Record<string, ExplorerNote> = {
  humpback: {
    habitat: 'Migrates between cold feeding grounds and warm breeding waters, including Hawaiʻi.',
    trait: 'Long flippers help it turn. Baleen plates strain krill and small fish from the water.',
    source: 'https://www.fisheries.noaa.gov/species/humpback-whale',
  },
  diver: {
    habitat: 'Coastal reefs, kelp forests, and open water within human breath-hold limits.',
    trait: 'A freediver descends on one breath and uses fins to move efficiently through the water.',
  },
  sailfish: {
    habitat: 'Warm open waters of the Indo-Pacific.',
    trait: 'Its tall dorsal sail folds down into a groove along its back when swimming.',
    source: 'https://australian.museum/learn/animals/fishes/sailfish-istiophorus-platypterus/',
  },
  mako: {
    habitat: 'Open ocean in temperate and tropical waters.',
    trait: 'A streamlined body and crescent-shaped tail suit life as a fast pursuit predator.',
    source: 'https://ocean.si.edu/ocean-life/sharks-rays/shortfin-mako-shark',
  },
  tuna: {
    habitat: 'The Atlantic and Mediterranean, with migrations across ocean basins.',
    trait: 'Atlantic bluefin retain metabolic heat, allowing their swimming muscles to stay warmer than the surrounding water.',
    source: 'https://www.fisheries.noaa.gov/species/western-atlantic-bluefin-tuna',
  },
  orca: {
    habitat: 'Oceans around the world, from coastal waters to the open sea.',
    trait: 'Orcas live in social groups. Different populations use distinct calls and hunting techniques.',
    source: 'https://www.fisheries.noaa.gov/species/killer-whale',
  },
  sperm_whale: {
    habitat: 'Deep offshore waters, including the waters beyond continental shelves.',
    trait: 'Sperm whales use powerful echolocation clicks to hunt for squid and fish in the dark.',
    source: 'https://www.fisheries.noaa.gov/species/sperm-whale',
  },
  manta: {
    habitat: 'Tropical and subtropical seas, from productive coastlines to the open ocean.',
    trait: 'Two lobes beside its mouth funnel plankton-rich water toward filtering structures in its gills.',
    source: 'https://www.fisheries.noaa.gov/species/giant-manta-ray',
  },
  oarfish: {
    habitat: 'Open-ocean midwater, where adult fish are seldom seen from the surface.',
    trait: 'A long dorsal fin ripples along its ribbon-shaped body and can propel it while it hangs nearly upright.',
    source: 'https://www.floridamuseum.ufl.edu/discover-fish/species-profiles/oarfish/',
  },
  sunfish: {
    habitat: 'Temperate and tropical open seas, from the surface to much deeper foraging waters.',
    trait: 'Its tall dorsal and anal fins provide propulsion, and a rounded clavus takes the place of a conventional tail fin.',
    source: 'https://www.montereybayaquarium.org/animals-the-ocean/animals-a-to-z/ocean-sunfish',
  },
  anglerfish: {
    habitat: 'Dark, open midwater far below the surface.',
    trait: 'The female black seadevil carries a glowing lure above her mouth to draw prey close.',
    source: 'https://www.montereybayaquarium.org/animals-the-ocean/animals-a-to-z/deep-sea-anglerfish',
  },
  snailfish: {
    habitat: 'The hadal zone of the Mariana Trench.',
    trait: 'A soft body and the absence of a gas-filled swim bladder suit life under extreme pressure.',
    source: 'https://www.whoi.edu/oceanus/feature/squishy-survivor-snailfish-hadal-zone/',
  },
  greenland_shark: {
    habitat: 'Cold Arctic and North Atlantic waters.',
    trait: 'This slow-moving shark can live for centuries and grows exceptionally slowly.',
    source: 'https://oceanservice.noaa.gov/facts/greenland-shark.html',
  },
};
