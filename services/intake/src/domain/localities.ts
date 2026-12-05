// Mumbai locality spellings and their one clean name (CR-014 step 2, brief §15.5). Data only.
/** Common Mumbai spellings → one name (brief §15.5). Keys are lower-case with punctuation removed. */
export const LOCALITY_VARIANTS: Readonly<Record<string, string>> = {
  'andheri w': 'Andheri West', 'andheri west': 'Andheri West', 'andheri e': 'Andheri East', 'andheri east': 'Andheri East',
  'bandra w': 'Bandra West', 'bandra west': 'Bandra West', 'bandra e': 'Bandra East', 'bandra east': 'Bandra East',
  'khar w': 'Khar West', 'khar west': 'Khar West', 'khar': 'Khar West', 'khar e': 'Khar East',
  'santacruz w': 'Santacruz West', 'santacruz west': 'Santacruz West', 'santacruz e': 'Santacruz East', 'santa cruz w': 'Santacruz West',
  'juhu': 'Juhu', 'vile parle w': 'Vile Parle West', 'vile parle e': 'Vile Parle East', 'parla e': 'Vile Parle East', 'parla east': 'Vile Parle East', 'parla w': 'Vile Parle West', 'parla west': 'Vile Parle West',
  'goregaon w': 'Goregaon West', 'goregaon e': 'Goregaon East', 'malad w': 'Malad West', 'malad e': 'Malad East',
  'borivali w': 'Borivali West', 'borivali e': 'Borivali East', 'kandivali w': 'Kandivali West', 'kandivali e': 'Kandivali East',
  'mulund w': 'Mulund West', 'mulund e': 'Mulund East', 'ghatkopar w': 'Ghatkopar West', 'ghatkopar e': 'Ghatkopar East',
  'dadar w': 'Dadar West', 'dadar e': 'Dadar East', 'lower parel': 'Lower Parel', 'worli': 'Worli', 'prabhadevi': 'Prabhadevi',
  'powai': 'Powai', 'chembur': 'Chembur', 'colaba': 'Colaba', 'malabar hill': 'Malabar Hill', 'marine drive': 'Marine Drive',
  'lokhandwala': 'Lokhandwala', 'oshiwara': 'Oshiwara', 'thane w': 'Thane West', 'thane west': 'Thane West', 'thane e': 'Thane East',
};
