// Ghana regions and their major cities / towns, used by checkout.
// "Other (not listed)" lets shoppers type a town that isn't in the list.
export const OTHER_CITY = 'Other (not listed)';

/** Countries we ship to outside Ghana. "Other" lets the shopper type one. */
export const INTERNATIONAL_COUNTRIES = [
  { name: 'Nigeria', code: 'NG' },
  { name: 'United Kingdom', code: 'GB' },
  { name: 'United States', code: 'US' },
  { name: 'Canada', code: 'CA' },
  { name: 'Other', code: '' },
];

export const GHANA_REGIONS_CITIES: Record<string, string[]> = {
  'Greater Accra': [
    'Accra', 'Tema', 'Madina', 'Ashaiman', 'Teshie', 'Nungua', 'Dansoman', 'Adenta', 'Dome',
    'Achimota', 'Lapaz', 'Spintex', 'East Legon', 'Osu', 'Labadi', 'Sakumono', 'Prampram',
    'Ada Foah', 'Dodowa', 'Amasaman', 'Pokuase', 'Weija', 'Gbawe', 'Kaneshie', 'Nima',
    'Kotobabi', 'Abeka', 'Tesano', 'Cantonments', 'Airport Residential', 'Labone', 'La',
    'Sowutuom', 'Taifa', 'Kwabenya', 'Oyibi', 'Afienya', 'Kpone', 'Tema New Town', 'Mamprobi',
    'Bortianor', 'Kasoa Toll Booth', 'Santa Maria', 'Haatso', 'Ogbojo', 'Ashaley Botwe',
  ],
  'Ashanti': [
    'Kumasi', 'Obuasi', 'Ejisu', 'Konongo', 'Mampong', 'Bekwai', 'Offinso', 'Tepa', 'Agona',
    'Effiduase', 'Juaso', 'Kuntanase', 'Nkawie', 'Bantama', 'Asokwa', 'Suame', 'Old Tafo',
    'Asokore Mampong', 'Ejura', 'Adum', 'Atonsu', 'Tanoso', 'Abuakwa', 'Kwadaso', 'Santasi',
    'Ahodwo', 'Tafo', 'Manso Nkwanta', 'New Edubiase', 'Fomena', 'Jacobu', 'Kodie',
  ],
  'Western': [
    'Sekondi-Takoradi', 'Takoradi', 'Sekondi', 'Tarkwa', 'Axim', 'Prestea', 'Shama',
    'Agona Nkwanta', 'Bogoso', 'Half Assini', 'Elubo', 'Daboase', 'Mpohor', 'Nsuaem',
    'Wassa Akropong', 'Esiama', 'Apowa', 'Inchaban', 'Anyinase', 'Bonsaso',
  ],
  'Central': [
    'Cape Coast', 'Kasoa', 'Winneba', 'Agona Swedru', 'Mankessim', 'Saltpond', 'Elmina',
    'Dunkwa-on-Offin', 'Assin Foso', 'Twifo Praso', 'Apam', 'Ajumako', 'Breman Asikuma',
    'Anomabo', 'Komenda', 'Abura Dunkwa', 'Nyakrom', 'Bawjiase', 'Gomoa Fetteh', 'Moree',
    'Assin Bereku', 'Diaso',
  ],
  'Eastern': [
    'Koforidua', 'Nkawkaw', 'Suhum', 'Akosombo', 'Begoro', 'Mpraeso', 'Akim Oda', 'Kibi',
    'Nsawam', 'Aburi', 'Akropong', 'Akuapem Mampong', 'Somanya', 'Kpong', 'Asamankese',
    'New Tafo', 'Kade', 'Akwatia', 'Donkorkrom', 'Anyinam', 'Osino', 'Kwabeng', 'Adukrom',
    'Mamfe', 'Ayirebi', 'Kyebi',
  ],
  'Volta': [
    'Ho', 'Hohoe', 'Keta', 'Aflao', 'Kpando', 'Anloga', 'Sogakope', 'Akatsi', 'Denu',
    'Dzodze', 'Kpeve', 'Adidome', 'Have', 'Vakpo', 'Peki', 'Abor', 'Kpetoe', 'Dabala',
    'Ave Dakpa', 'Adaklu', 'Tsito', 'Hodzo',
  ],
  'Northern': [
    'Tamale', 'Yendi', 'Savelugu', 'Tolon', 'Bimbilla', 'Gushegu', 'Karaga', 'Kumbungu',
    'Saboba', 'Zabzugu', 'Wulensi', 'Sang', 'Tatale', 'Nanton', 'Sagnarigu', 'Kpandai',
  ],
  'Upper East': [
    'Bolgatanga', 'Bawku', 'Navrongo', 'Zebilla', 'Paga', 'Sandema', 'Bongo', 'Garu',
    'Tongo', 'Pusiga', 'Zuarungu', 'Chiana', 'Bawku West', 'Nangodi',
  ],
  'Upper West': [
    'Wa', 'Tumu', 'Lawra', 'Jirapa', 'Nadowli', 'Nandom', 'Wechiau', 'Funsi', 'Hamile',
    'Gwollu', 'Kaleo', 'Han', 'Issa', 'Lambussie',
  ],
  'Bono': [
    'Sunyani', 'Berekum', 'Dormaa Ahenkro', 'Wenchi', 'Sampa', 'Drobo', 'Nsoatre', 'Odumase',
    'Chiraa', 'Fiapre', 'Kwatire', 'Nsawkaw', 'Dormaa Akwamu', 'Seikwa', 'Banda Ahenkro',
  ],
  'Bono East': [
    'Techiman', 'Kintampo', 'Nkoranza', 'Atebubu', 'Yeji', 'Prang', 'Kwame Danso', 'Jema',
    'Tuobodom', 'Busunya', 'Amantin', 'Kajaji', 'Sabule',
  ],
  'Ahafo': [
    'Goaso', 'Bechem', 'Duayaw Nkwanta', 'Hwidiem', 'Kukuom', 'Mim', 'Acherensua', 'Kenyasi',
    'Ntotroso', 'Sankore', 'Yamfo', 'Tepa Junction',
  ],
  'North East': [
    'Nalerigu', 'Walewale', 'Gambaga', 'Bunkpurugu', 'Chereponi', 'Nakpanduri', 'Langbinsi',
    'Yagaba', 'Wungu',
  ],
  'Savannah': [
    'Damongo', 'Bole', 'Salaga', 'Sawla', 'Daboya', 'Buipe', 'Larabanga', 'Tuna', 'Yapei',
    'Kpalbe', 'Busunu',
  ],
  'Oti': [
    'Dambai', 'Jasikan', 'Kadjebi', 'Nkwanta', 'Kete Krachi', 'Worawora', 'Kpassa',
    'Brewaniase', 'Chinderi', 'Ahamansu', 'Bowiri',
  ],
  'Western North': [
    'Sefwi Wiawso', 'Bibiani', 'Juaboso', 'Enchi', 'Akontombra', 'Bodi', 'Sefwi Bekwai',
    'Dadieso', 'Essam', 'Sefwi Asawinso', 'Awaso',
  ],
};
