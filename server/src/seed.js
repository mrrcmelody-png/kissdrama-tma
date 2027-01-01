/**
 * Seed KissDrama database with sample vertical short-drama series & episodes.
 * Safe to run repeatedly (idempotent when dramas already exist unless force=true).
 */
export const SAMPLE_DRAMAS = [
  {
    slug: 'secret-bride-of-phnom-penh-ceo',
    title_en: "The CEO's Secret Contract Bride",
    title_km: 'កូនក្រមុំកិច្ចសន្យារបស់អគ្គនាយក',
    synopsis_en:
      'After being betrayed at the altar, Dara signs a 100-day marriage contract with a ruthless tech billionaire—only to discover he has been protecting her from the shadows for years.',
    synopsis_km:
      'បន្ទាប់ពីត្រូវបានក្បត់នៅថ្ងៃរៀបការ តារាបានចុះកិច្ចសន្យារៀបការ ១០០ ថ្ងៃជាមួយអគ្គនាយកកំពូលអ្នកមាន ប៉ុន្តែក្រោយមកនាងទើបដឹងថា គាត់បានការពារនាងដោយស្ងាត់ៗអស់ជាច្រើនឆ្នាំមកហើយ។',
    genre: 'Romance',
    tags: ['CEO', 'Contract Marriage', 'Sweet Revenge'],
    poster_url: '/posters/ceo-bride.svg',
    backdrop_url: '/posters/ceo-bride.svg',
    is_featured: 1,
    is_hot: 1,
    release_year: 2026,
    views_count: 184200,
    likes_count: 24500,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Betrayed at the Altar',
        title_km: 'ត្រូវក្បត់នៅមុខអាសនៈ',
        caption_en: 'He walked in when everyone laughed at her... #KissDrama #CEO',
        caption_km: 'គាត់ដើរចូលមកចំពេលគ្រប់គ្នាកំពុងសើចចំអកឱ្យនាង...',
        video_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        stream_type: 'hls',
        duration_sec: 72,
        likes_count: 8420,
        views_count: 68200,
      },
      {
        episode_number: 2,
        title_en: 'The 100-Day Ring',
        title_km: 'ចិញ្ចៀនកិច្ចសន្យា ១០០ ថ្ងៃ',
        caption_en: 'Sign this paper, and nobody touches you again.',
        caption_km: 'ចុះហត្ថលេខាលើក្រដាសនេះ គ្មានអ្នកណាហ៊ានប៉ះពាល់នាងទៀតទេ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        stream_type: 'mp4',
        duration_sec: 65,
        likes_count: 6150,
        views_count: 45100,
      },
      {
        episode_number: 3,
        title_en: 'Midnight Gala Confrontation',
        title_km: 'ការប្រឈមមុខក្នុងពិធីជប់លៀង',
        caption_en: 'Her ex froze when he saw who held her hand.',
        caption_km: 'សង្សារចាស់របស់នាងភ្ញាក់ផ្អើលស្ទើរគាំង ពេលឃើញអ្នកកាន់ដៃនាង។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
        stream_type: 'mp4',
        duration_sec: 58,
        likes_count: 5230,
        views_count: 39400,
      },
      {
        episode_number: 4,
        title_en: 'The Hidden Photo',
        title_km: 'រូបថតអាថ៌កំបាំង',
        caption_en: 'Why does he keep a picture of her from 6 years ago?',
        caption_km: 'ហេតុអ្វីបានជាគាត់រក្សាទុករូបថតនាងកាលពី ៦ ឆ្នាំមុន?',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
        stream_type: 'mp4',
        duration_sec: 64,
        likes_count: 4700,
        views_count: 31500,
      },
    ],
  },
  {
    slug: 'ashes-of-the-heiress',
    title_en: 'Reborn Heiress Strikes Back',
    title_km: 'ការសងសឹករបស់អ្នកស្នងមរតក',
    synopsis_en:
      'Framed by her stepsister and left for dead, Sophia returns under a new identity to reclaim her family empire piece by piece.',
    synopsis_km:
      'ត្រូវប្អូនស្រីចុងទម្លាក់កំហុស និងប៉ុនប៉ងផ្តាច់ជីវិត សូហ្វៀបានត្រឡប់មកវិញក្រោមអត្តសញ្ញាណថ្មី ដើម្បីដណ្តើមយកមរតកគ្រួសារមកវិញ។',
    genre: 'Revenge',
    tags: ['Revenge', 'Heiress', 'Plot Twist'],
    poster_url: '/posters/ashes-heiress.svg',
    backdrop_url: '/posters/ashes-heiress.svg',
    is_featured: 1,
    is_hot: 1,
    release_year: 2026,
    views_count: 152900,
    likes_count: 19800,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Back From the Fire',
        title_km: 'រស់ឡើងវិញពីភ្លើងគំនុំ',
        caption_en: 'She stepped into the boardroom wearing crimson.',
        caption_km: 'នាងដើរចូលបន្ទប់ប្រជុំជាមួយឈុតក្រហមដ៏មានអំណាច។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
        stream_type: 'mp4',
        duration_sec: 61,
        likes_count: 7900,
        views_count: 61000,
      },
      {
        episode_number: 2,
        title_en: 'The Forged Will',
        title_km: 'បណ្តាំមរតកក្លែងក្លាយ',
        caption_en: 'One signature away from ruining them all.',
        caption_km: 'នៅសល់តែមួយហត្ថលេខាប៉ុណ្ណោះ ដើម្បីបកអាក្រាតពួកគេទាំងអស់។',
        video_url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
        stream_type: 'hls',
        duration_sec: 70,
        likes_count: 6200,
        views_count: 48200,
      },
      {
        episode_number: 3,
        title_en: 'Checkmate at Auction',
        title_km: 'អន្ទាក់ក្នុងពិធីដេញថ្លៃ',
        caption_en: 'She outbid her stepsister with their own stolen money.',
        caption_km: 'នាងដេញថ្លៃឈ្នះប្អូនស្រីចុង ដោយប្រើលុយដែលពួកគេធ្លាប់លួច។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
        stream_type: 'mp4',
        duration_sec: 67,
        likes_count: 5700,
        views_count: 43700,
      },
    ],
  },
  {
    slug: 'neon-shadow-protocol',
    title_en: 'Midnight Cipher: Phnom Penh',
    title_km: 'លេខកូដកណ្តាលអធ្រាត្រ',
    synopsis_en:
      'An undercover courier intercepts an encrypted drive meant for a shadowy syndicate, sparking a 48-hour chase across neon-lit alleys.',
    synopsis_km:
      'អ្នកនាំសារសម្ងាត់ម្នាក់បានស្ទាក់ចាប់ដ្រាយអ៊ីនគ្រីបរបស់ក្រុមឧក្រិដ្ឋជន ដែលបង្កឱ្យមានការដេញតាមដ៏គ្រោះថ្នាក់រយៈពេល ៤៨ ម៉ោង។',
    genre: 'Thriller',
    tags: ['Action', 'Espionage', 'Mystery'],
    poster_url: '/posters/neon-shadow.svg',
    backdrop_url: '/posters/neon-shadow.svg',
    is_featured: 1,
    is_hot: 0,
    release_year: 2026,
    views_count: 98400,
    likes_count: 13200,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Dead Drop at Pier 9',
        title_km: 'កញ្ចប់សម្ងាត់នៅកំពង់ផែលេខ ៩',
        caption_en: 'Never open the silver briefcase.',
        caption_km: 'កុំបើកកាបូបដែកពណ៌ប្រាក់នោះឱ្យសោះ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4',
        stream_type: 'mp4',
        duration_sec: 55,
        likes_count: 5400,
        views_count: 39800,
      },
      {
        episode_number: 2,
        title_en: 'The Double Agent',
        title_km: 'ចារជនមុខពីរ',
        caption_en: 'His own handler gave the order.',
        caption_km: 'អ្នកបញ្ជាការផ្ទាល់របស់គេជាអ្នកចេញបញ្ជាសម្លាប់។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackOnStreetAndDirt.mp4',
        stream_type: 'mp4',
        duration_sec: 63,
        likes_count: 4200,
        views_count: 31600,
      },
      {
        episode_number: 3,
        title_en: 'Signal Lost',
        title_km: 'បាត់សញ្ញាទំនាក់ទំនង',
        caption_en: 'Three minutes before the server wipes itself.',
        caption_km: 'នៅសល់តែ ៣ នាទីទៀតទេ មុនពេលទិន្នន័យត្រូវលុបចោលទាំងស្រុង។',
        video_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        stream_type: 'hls',
        duration_sec: 69,
        likes_count: 3600,
        views_count: 27000,
      },
    ],
  },
  {
    slug: 'moonlight-pavilion-curse',
    title_en: 'Empress of the Crimson Moon',
    title_km: 'ព្រះនាងក្រោមពន្លឺចន្ទក្រហម',
    synopsis_en:
      'Transported into an ancient royal court, a modern forensic doctor must clear a general accused of treason before the red moon rises.',
    synopsis_km:
      'វេជ្ជបណ្ឌិតសម័យទំនើបម្នាក់បានឆ្លងភពទៅសម័យបុរាណ ហើយត្រូវជួយលាងមន្ទិលឱ្យមេទ័ពម្នាក់មុនពេលព្រះចន្ទក្រហមរះឡើង។',
    genre: 'Fantasy',
    tags: ['Time Travel', 'Historical', 'Royal'],
    poster_url: '/posters/crimson-moon.svg',
    backdrop_url: '/posters/crimson-moon.svg',
    is_featured: 0,
    is_hot: 1,
    release_year: 2025,
    views_count: 112300,
    likes_count: 16400,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Awakening in Silk',
        title_km: 'ភ្ញាក់ដឹងខ្លួនក្នុងឈុតបុរាណ',
        caption_en: 'Wrong century, wrong palace, deadly secret.',
        caption_km: 'ខុសសម័យ ខុសវាំង តែអាថ៌កំបាំងពិតជាសាហាវ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        stream_type: 'mp4',
        duration_sec: 60,
        likes_count: 6800,
        views_count: 49100,
      },
      {
        episode_number: 2,
        title_en: 'Poison in the Jade Cup',
        title_km: 'ថ្នាំពុលក្នុងពែងត្បូង',
        caption_en: 'Only she noticed the silver needle turning black.',
        caption_km: 'មានតែនាងម្នាក់គត់ដែលដឹងថាម្ជុលប្រាក់ប្រែពណ៌ខ្មៅ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
        stream_type: 'mp4',
        duration_sec: 58,
        likes_count: 5100,
        views_count: 34200,
      },
      {
        episode_number: 3,
        title_en: 'Oath Under Lanterns',
        title_km: 'ពាក្យសច្ចាក្រោមគោមភ្លើង',
        caption_en: 'If I survive tonight, I am coming back for you.',
        caption_km: 'បើយប់នេះខ្ញុំនៅរស់ ខ្ញុំនឹងត្រឡប់មករកអ្នកវិញ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
        stream_type: 'mp4',
        duration_sec: 64,
        likes_count: 4500,
        views_count: 29000,
      },
    ],
  },
  {
    slug: 'billionaires-double-life',
    title_en: "Billionaire's Double Life",
    title_km: 'ជីវិតសម្ងាត់របស់មហាសេដ្ឋី',
    synopsis_en:
      'She married a quiet delivery driver to escape her greedy relatives—never knowing he owns the very skyscraper where they work.',
    synopsis_km:
      'នាងបានរៀបការជាមួយអ្នកដឹកជញ្ជូនម្នាក់ដើម្បីគេចពីសាច់ញាតិលោភលន់ ដោយមិនដឹងថាគាត់ជាម្ចាស់ក្រុមហ៊ុនធំបំផុតក្នុងទីក្រុងនោះទេ។',
    genre: 'Romance',
    tags: ['Billionaire', 'Secret Identity', 'Sweet'],
    poster_url: '/posters/billionaire-secret.svg',
    backdrop_url: '/posters/billionaire-secret.svg',
    is_featured: 1,
    is_hot: 1,
    release_year: 2026,
    views_count: 241500,
    likes_count: 31200,
    episodes: [
      {
        episode_number: 1,
        title_en: 'The Humiliated Son-in-Law',
        title_km: 'កូនប្រសារដែលត្រូវគេមើលងាយ',
        caption_en: 'Everyone laughed at his old scooter—until the black convoy arrived.',
        caption_km: 'គ្រប់គ្នាសើចចំអកម៉ូតូចាស់របស់គាត់ រហូតដល់ក្បួនឡានទំនើបមកដល់។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
        stream_type: 'mp4',
        duration_sec: 68,
        likes_count: 11200,
        views_count: 92400,
      },
      {
        episode_number: 2,
        title_en: 'Black Card on the Table',
        title_km: 'កាតខ្មៅនៅលើតុ',
        caption_en: 'Buy the entire boutique—now.',
        caption_km: 'ទិញហាងសម្លៀកបំពាក់នេះទាំងមូលឥឡូវនេះ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
        stream_type: 'mp4',
        duration_sec: 62,
        likes_count: 9800,
        views_count: 74100,
      },
      {
        episode_number: 3,
        title_en: 'Kneel Before the Chairman',
        title_km: 'ប្រធានក្រុមហ៊ុនពិតប្រាកដ',
        caption_en: 'Her cousin realized who she just insulted.',
        caption_km: 'បងប្អូនជីដូនមួយរបស់នាងទើបដឹងថាខ្លួនទើបមើលងាយអ្នកណា។',
        video_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        stream_type: 'hls',
        duration_sec: 74,
        likes_count: 10200,
        views_count: 75000,
      },
    ],
  },
  {
    slug: 'mafia-kings-forbidden-vow',
    title_en: "Mafia King's Forbidden Vow",
    title_km: 'ពាក្យសម្បថហាមឃាត់របស់ស្តេចម៉ាហ្វីយ៉ា',
    synopsis_en:
      'Trapped in a dangerous debt, violinist Elena becomes the sole obsession of the city’s most feared syndicate boss.',
    synopsis_km:
      'ជាប់បំណុលដ៏គ្រោះថ្នាក់ តន្ត្រីករស្រីម្នាក់បានក្លាយជាចំណាប់ខ្មាំង និងជាទីស្រឡាញ់តែមួយគត់របស់មេម៉ាហ្វីយ៉ា។',
    genre: 'Thriller',
    tags: ['Dangerous Love', 'Mafia', 'Obsession'],
    poster_url: '/posters/mafia-vow.svg',
    backdrop_url: '/posters/mafia-vow.svg',
    is_featured: 0,
    is_hot: 1,
    release_year: 2026,
    views_count: 196800,
    likes_count: 26900,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Rainy Night Deal',
        title_km: 'កិច្ចព្រមព្រៀងយប់ភ្លៀង',
        caption_en: 'Play one song for me, and your debt disappears.',
        caption_km: 'លេងភ្លេងមួយបទឱ្យខ្ញុំស្តាប់ បំណុលទាំងអស់នឹងរលាយ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
        stream_type: 'mp4',
        duration_sec: 63,
        likes_count: 9900,
        views_count: 81000,
      },
      {
        episode_number: 2,
        title_en: 'Bulletproof Embrace',
        title_km: 'ការពារនៅកណ្តាលគ្រាប់កាំភ្លើង',
        caption_en: 'He took the hit without blinking.',
        caption_km: 'គាត់រងគ្រាប់ជំនួសនាងដោយមិនញញើត។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4',
        stream_type: 'mp4',
        duration_sec: 59,
        likes_count: 8500,
        views_count: 60200,
      },
      {
        episode_number: 3,
        title_en: 'Escape or Stay',
        title_km: 'រត់គេច ឬនៅក្បែរ',
        caption_en: 'The door is unlocked, yet she turned back.',
        caption_km: 'ទ្វារបើកចំហហើយ តែនាងបែរជាដើរត្រឡប់ក្រោយវិញ។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        stream_type: 'mp4',
        duration_sec: 66,
        likes_count: 8500,
        views_count: 55600,
      },
    ],
  },
  {
    slug: 'stolen-twin-ruthless-game',
    title_en: 'Stolen Twin, Ruthless Game',
    title_km: 'បងប្អូនភ្លោះ និងល្បែងសងសឹក',
    synopsis_en:
      'When her twin sister vanishes before the wedding, Maya steps into her heels to expose the traitor inside the empire.',
    synopsis_km:
      'ពេលប្អូនស្រីភ្លោះបាត់ខ្លួនមុនថ្ងៃរៀបការ ម៉ាយ៉ាបានក្លែងខ្លួនជំនួស ដើម្បីស្វែងរកជនក្បត់ក្នុងគ្រួសារ។',
    genre: 'Revenge',
    tags: ['Twins', 'Plot Twist', 'High Stakes'],
    poster_url: '/posters/twin-revenge.svg',
    backdrop_url: '/posters/twin-revenge.svg',
    is_featured: 0,
    is_hot: 0,
    release_year: 2026,
    views_count: 134000,
    likes_count: 17100,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Mirror Swap',
        title_km: 'ប្តូរអត្តសញ្ញាណមុខកញ្ចក់',
        caption_en: 'Same face, colder heart.',
        caption_km: 'មុខដូចគ្នា តែចិត្តរឹងមាំជាងមុន។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackOnStreetAndDirt.mp4',
        stream_type: 'mp4',
        duration_sec: 57,
        likes_count: 6400,
        views_count: 51200,
      },
      {
        episode_number: 2,
        title_en: 'The Passcode Trap',
        title_km: 'អន្ទាក់លេខសម្ងាត់',
        caption_en: 'He tested her with a question only the real bride knew.',
        caption_km: 'គាត់សាកល្បងនាងជាមួយសំណួរដែលមានតែកូនក្រមុំពិតប៉ុណ្ណោះដែលដឹង។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
        stream_type: 'mp4',
        duration_sec: 61,
        likes_count: 5600,
        views_count: 42800,
      },
    ],
  },
  {
    slug: 'the-hidden-royal-healer',
    title_en: 'The Hidden Royal Healer',
    title_km: 'គ្រូពេទ្យអាថ៌កំបាំងក្នុងវាំង',
    synopsis_en:
      'Banished to the outer courtyard, a young herbalist saves the dying crown prince and upends palace politics.',
    synopsis_km:
      'ត្រូវគេបណ្តេញទៅដំណាក់ក្រៅ គ្រូពេទ្យវ័យក្មេងម្នាក់បានជួយសង្គ្រោះព្រះអង្គម្ចាស់ និងផ្លាស់ប្តូរជោគវាសនាទាំងស្រុង។',
    genre: 'Fantasy',
    tags: ['Heartwarming', 'Palace', 'Miracle'],
    poster_url: '/posters/royal-doctor.svg',
    backdrop_url: '/posters/royal-doctor.svg',
    is_featured: 0,
    is_hot: 0,
    release_year: 2026,
    views_count: 118500,
    likes_count: 14900,
    episodes: [
      {
        episode_number: 1,
        title_en: 'Midnight Pulse',
        title_km: 'ជីពចរកណ្តាលអធ្រាត្រ',
        caption_en: 'Every imperial physician gave up—except her.',
        caption_km: 'គ្រូពេទ្យហ្លួងទាំងអស់បោះបង់ចោល លើកលែងតែនាង។',
        video_url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
        stream_type: 'hls',
        duration_sec: 70,
        likes_count: 7800,
        views_count: 61500,
      },
      {
        episode_number: 2,
        title_en: 'Golden Needle',
        title_km: 'ម្ជុលមាសសង្គ្រោះជីវិត',
        caption_en: 'Three breaths to bring him back.',
        caption_km: 'ដង្ហើមបីដងចុងក្រោយដើម្បីដាស់ទ្រង់។',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
        stream_type: 'mp4',
        duration_sec: 63,
        likes_count: 7100,
        views_count: 57000,
      },
    ],
  },
];

export function seedDatabase(db, { force = false } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM dramas').get();
  if (existing.cnt > 0 && !force) {
    return { seeded: false, dramaCount: existing.cnt };
  }

  if (force) {
    db.exec('DELETE FROM episodes; DELETE FROM dramas;');
  }

  const insertDrama = db.prepare(`
    INSERT INTO dramas (
      slug, title_en, title_km, synopsis_en, synopsis_km,
      genre, tags, poster_url, backdrop_url, total_episodes,
      views_count, likes_count, is_featured, is_hot, release_year
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertEpisode = db.prepare(`
    INSERT INTO episodes (
      drama_id, episode_number, title_en, title_km,
      caption_en, caption_km, video_url, stream_type,
      thumbnail_url, duration_sec, likes_count, views_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const drama of SAMPLE_DRAMAS) {
      const info = insertDrama.run(
        drama.slug,
        drama.title_en,
        drama.title_km,
        drama.synopsis_en,
        drama.synopsis_km,
        drama.genre,
        JSON.stringify(drama.tags),
        drama.poster_url,
        drama.backdrop_url,
        drama.episodes.length,
        drama.views_count,
        drama.likes_count,
        drama.is_featured,
        drama.is_hot,
        drama.release_year,
      );
      const dramaId = Number(info.lastInsertRowid);

      for (const ep of drama.episodes) {
        insertEpisode.run(
          dramaId,
          ep.episode_number,
          ep.title_en,
          ep.title_km,
          ep.caption_en,
          ep.caption_km,
          ep.video_url,
          ep.stream_type,
          drama.poster_url,
          ep.duration_sec,
          ep.likes_count,
          ep.views_count,
        );
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('catalog_initialized', '1')",
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { seeded: true, dramaCount: SAMPLE_DRAMAS.length };
}

// Allow running `npm run seed` directly
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const { loadConfig } = await import('./config.js');
  const { initDatabase } = await import('./db.js');
  const config = loadConfig();
  const db = initDatabase(config.dbPath);
  const res = seedDatabase(db, { force: true });
  console.log('[seed] Database seeded:', res);
  db.close();
}
