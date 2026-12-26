/**
 * The SCA/WCR Coffee Taster's Flavor Wheel, from roast-log-handoff/data/sca-flavour-wheel.json.
 * SCA/WCR Coffee Taster's Flavor Wheel (English, 8.5x11 PDF). Colours sampled from the official PDF. Licence CC BY-NC-ND 4.0: fine for personal use; commercial use needs SCA permission.
 */

export interface WheelWord { name: string; color: string }
export interface WheelGroup { name: string; color: string; words: readonly WheelWord[] }
export interface WheelFamily { name: string; color: string; groups: readonly WheelGroup[] }

export const FLAVOUR_WHEEL: readonly WheelFamily[] = [
  {
    "name": "Floral",
    "color": "#EC008B",
    "groups": [
      {
        "name": "Black tea",
        "color": "#AD657C",
        "words": [
          {
            "name": "Black tea",
            "color": "#AD657C"
          }
        ]
      },
      {
        "name": "Floral",
        "color": "#EE4C8E",
        "words": [
          {
            "name": "Chamomile",
            "color": "#FCAF26"
          },
          {
            "name": "Rose",
            "color": "#E374A6"
          },
          {
            "name": "Jasmine",
            "color": "#FFFDE9"
          }
        ]
      }
    ]
  },
  {
    "name": "Fruity",
    "color": "#ED1C24",
    "groups": [
      {
        "name": "Berry",
        "color": "#EE2E42",
        "words": [
          {
            "name": "Blackberry",
            "color": "#0A091A"
          },
          {
            "name": "Raspberry",
            "color": "#E32E86"
          },
          {
            "name": "Blueberry",
            "color": "#6569AB"
          },
          {
            "name": "Strawberry",
            "color": "#EE2B3C"
          }
        ]
      },
      {
        "name": "Dried fruit",
        "color": "#D5444E",
        "words": [
          {
            "name": "Raisin",
            "color": "#9E2478"
          },
          {
            "name": "Prune",
            "color": "#84558E"
          }
        ]
      },
      {
        "name": "Other fruit",
        "color": "#F16548",
        "words": [
          {
            "name": "Coconut",
            "color": "#E28D2A"
          },
          {
            "name": "Cherry",
            "color": "#E61457"
          },
          {
            "name": "Pomegranate",
            "color": "#EF3F5C"
          },
          {
            "name": "Pineapple",
            "color": "#F99D1C"
          },
          {
            "name": "Grape",
            "color": "#9EC435"
          },
          {
            "name": "Apple",
            "color": "#6BC071"
          },
          {
            "name": "Peach",
            "color": "#F27F51"
          },
          {
            "name": "Pear",
            "color": "#B2A920"
          }
        ]
      },
      {
        "name": "Citrus fruit",
        "color": "#FDB812",
        "words": [
          {
            "name": "Grapefruit",
            "color": "#F15B61"
          },
          {
            "name": "Orange",
            "color": "#F47920"
          },
          {
            "name": "Lemon",
            "color": "#F6D800"
          },
          {
            "name": "Lime",
            "color": "#90C155"
          }
        ]
      }
    ]
  },
  {
    "name": "Sour/Fermented",
    "color": "#F4CD00",
    "groups": [
      {
        "name": "Sour",
        "color": "#E0D728",
        "words": [
          {
            "name": "Sour aromatics",
            "color": "#C0BD1E"
          },
          {
            "name": "Acetic acid",
            "color": "#9EC58B"
          },
          {
            "name": "Butyric acid",
            "color": "#D6C408"
          },
          {
            "name": "Isovaleric acid",
            "color": "#72C059"
          },
          {
            "name": "Citric acid",
            "color": "#E5D50C"
          },
          {
            "name": "Malic acid",
            "color": "#B4C425"
          }
        ]
      },
      {
        "name": "Alcohol/Fermented",
        "color": "#B0A017",
        "words": [
          {
            "name": "Winey",
            "color": "#A50870"
          },
          {
            "name": "Whiskey",
            "color": "#B03B54"
          },
          {
            "name": "Fermented",
            "color": "#D3A908"
          },
          {
            "name": "Overripe",
            "color": "#7E702A"
          }
        ]
      }
    ]
  },
  {
    "name": "Green/Vegetative",
    "color": "#017E3B",
    "groups": [
      {
        "name": "Olive oil",
        "color": "#9FB028",
        "words": [
          {
            "name": "Olive oil",
            "color": "#9FB028"
          }
        ]
      },
      {
        "name": "Raw",
        "color": "#6B8B38",
        "words": [
          {
            "name": "Raw",
            "color": "#6B8B38"
          }
        ]
      },
      {
        "name": "Green/Vegetative",
        "color": "#0BB151",
        "words": [
          {
            "name": "Under-ripe",
            "color": "#A8C946"
          },
          {
            "name": "Peapod",
            "color": "#49B44A"
          },
          {
            "name": "Fresh",
            "color": "#00AC6F"
          },
          {
            "name": "Dark green",
            "color": "#00603E"
          },
          {
            "name": "Vegetative",
            "color": "#09B26A"
          },
          {
            "name": "Hay-like",
            "color": "#9F9F23"
          },
          {
            "name": "Herb-like",
            "color": "#7BC258"
          }
        ]
      },
      {
        "name": "Beany",
        "color": "#6E9E94",
        "words": [
          {
            "name": "Beany",
            "color": "#6E9E94"
          }
        ]
      }
    ]
  },
  {
    "name": "Other",
    "color": "#00A5D0",
    "groups": [
      {
        "name": "Papery/Musty",
        "color": "#9BBBCA",
        "words": [
          {
            "name": "Stale",
            "color": "#667D6B"
          },
          {
            "name": "Cardboard",
            "color": "#DAC145"
          },
          {
            "name": "Papery",
            "color": "#FFFFFF"
          },
          {
            "name": "Woody",
            "color": "#725C28"
          },
          {
            "name": "Moldy/Damp",
            "color": "#A1AC74"
          },
          {
            "name": "Musty/Dusty",
            "color": "#CBA76A"
          },
          {
            "name": "Musty/Earthy",
            "color": "#948547"
          },
          {
            "name": "Animalic",
            "color": "#A0A277"
          },
          {
            "name": "Meaty brothy",
            "color": "#CB8178"
          },
          {
            "name": "Phenolic",
            "color": "#E77D88"
          }
        ]
      },
      {
        "name": "Chemical",
        "color": "#62C5DB",
        "words": [
          {
            "name": "Bitter",
            "color": "#70C9BF"
          },
          {
            "name": "Salty",
            "color": "#F6FBFE"
          },
          {
            "name": "Medicinal",
            "color": "#61A8C3"
          },
          {
            "name": "Petroleum",
            "color": "#00AAC0"
          },
          {
            "name": "Skunky",
            "color": "#5D8396"
          },
          {
            "name": "Rubber",
            "color": "#001832"
          }
        ]
      }
    ]
  },
  {
    "name": "Roasted",
    "color": "#D23828",
    "groups": [
      {
        "name": "Pipe tobacco",
        "color": "#A49562",
        "words": [
          {
            "name": "Pipe tobacco",
            "color": "#A49562"
          }
        ]
      },
      {
        "name": "Tobacco",
        "color": "#CEB37F",
        "words": [
          {
            "name": "Tobacco",
            "color": "#CEB37F"
          }
        ]
      },
      {
        "name": "Burnt",
        "color": "#B67F4D",
        "words": [
          {
            "name": "Acrid",
            "color": "#AFA069"
          },
          {
            "name": "Ashy",
            "color": "#94A893"
          },
          {
            "name": "Smoky",
            "color": "#A87E34"
          },
          {
            "name": "Brown roast",
            "color": "#835622"
          }
        ]
      },
      {
        "name": "Cereal",
        "color": "#EEC530",
        "words": [
          {
            "name": "Grain",
            "color": "#CFA488"
          },
          {
            "name": "Malt",
            "color": "#EA9A65"
          }
        ]
      }
    ]
  },
  {
    "name": "Spices",
    "color": "#B81141",
    "groups": [
      {
        "name": "Pungent",
        "color": "#724763",
        "words": [
          {
            "name": "Pungent",
            "color": "#724763"
          }
        ]
      },
      {
        "name": "Pepper",
        "color": "#DD1932",
        "words": [
          {
            "name": "Pepper",
            "color": "#DD1932"
          }
        ]
      },
      {
        "name": "Brown spice",
        "color": "#BC404C",
        "words": [
          {
            "name": "Anise",
            "color": "#C79E1C"
          },
          {
            "name": "Nutmeg",
            "color": "#A61A19"
          },
          {
            "name": "Cinnamon",
            "color": "#E59230"
          },
          {
            "name": "Clove",
            "color": "#B5786D"
          }
        ]
      }
    ]
  },
  {
    "name": "Nutty/Cocoa",
    "color": "#997B79",
    "groups": [
      {
        "name": "Nutty",
        "color": "#B59187",
        "words": [
          {
            "name": "Peanuts",
            "color": "#E4B609"
          },
          {
            "name": "Hazelnut",
            "color": "#935F23"
          },
          {
            "name": "Almond",
            "color": "#D9A99C"
          }
        ]
      },
      {
        "name": "Cocoa",
        "color": "#B27022",
        "words": [
          {
            "name": "Chocolate",
            "color": "#6B2920"
          },
          {
            "name": "Dark chocolate",
            "color": "#4A271E"
          }
        ]
      }
    ]
  },
  {
    "name": "Sweet",
    "color": "#F16521",
    "groups": [
      {
        "name": "Brown sugar",
        "color": "#CD7B90",
        "words": [
          {
            "name": "Molasses",
            "color": "#230008"
          },
          {
            "name": "Maple syrup",
            "color": "#D85E26"
          },
          {
            "name": "Caramelized",
            "color": "#DFA128"
          },
          {
            "name": "Honey",
            "color": "#F47D29"
          }
        ]
      },
      {
        "name": "Vanilla",
        "color": "#F6987C",
        "words": [
          {
            "name": "Vanilla",
            "color": "#F6987C"
          }
        ]
      },
      {
        "name": "Vanillin",
        "color": "#F37F87",
        "words": [
          {
            "name": "Vanillin",
            "color": "#F37F87"
          }
        ]
      },
      {
        "name": "Overall sweet",
        "color": "#DB7079",
        "words": [
          {
            "name": "Overall sweet",
            "color": "#DB7079"
          }
        ]
      },
      {
        "name": "Sweet aromatics",
        "color": "#CB3D6B",
        "words": [
          {
            "name": "Sweet aromatics",
            "color": "#CB3D6B"
          }
        ]
      }
    ]
  }
];

/** Official SCA wheel hex colour for a top-level flavour family. */
export const familyColor = (family: string): string | null =>
  FLAVOUR_WHEEL.find((f) => f.name === family)?.color ?? null;

const WHEEL_WORDS = FLAVOUR_WHEEL.flatMap((family) =>
  family.groups.flatMap((group) => group.words.map((word) => ({ word: word.name, family: family.name, group: group.name, color: word.color }))),
);

/** Exact SCA wheel hex colour for a tasting note (word → group → family). */
export const noteColor = (note: { word: string; family: string | null; group: string | null }): string | null =>
  WHEEL_WORDS.find((w) => w.word.toLowerCase() === note.word.toLowerCase() && w.family === note.family)?.color
  ?? FLAVOUR_WHEEL.find((f) => f.name === note.family)?.groups.find((g) => g.name === note.group)?.color
  ?? (note.family === null ? null : familyColor(note.family));

/** Relative luminance, 0 for black to 1 for white. */
export const luminance = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
};

/** Ink or white, whichever reads on the colour. */
export const textOn = (hex: string): string => (luminance(hex) > 0.18 ? "#161512" : "#FFFFFF");
