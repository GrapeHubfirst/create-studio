// The questions the Home chat asks, as data (home_chat_revamp 5.1 to 5.13 and 15.3). Each flow (one playbook) lists its
// questions in the order they are asked, each with a stable key, the question in plain words, its rows (the likely answers),
// the row Rendr picks when the member leaves it to Rendr (`recommended`, an index into `choices`), what it waits on (nothing,
// or an earlier key, the saved plan, an upload, the ad's style) and when it is skipped. The chat's playbooks
// (worker/home-chat/playbooks.js) print these so the model asks every no-wait question of a flow in one ask_many card, under
// the same keys, and the connector's numbered lines (package J) draw from the same list. Pure data: nothing here imports the
// connector or reads the network, so a test can hold every flow to the card's own limits.
//
// A question with no `choices` is typed (the typed row is on every question anyway); `rows` then says how the AI makes its
// rows. A question with `waits` is asked on a later card, after what it waits on is known: an earlier key, 'plan' (the saved
// plan), 'upload' (a file the member sent) or 'style' (the ad's style, whose own card it joins; `styles` names the styles it
// is for). `skip` says when the AI leaves it out because the brand or the ask already answers it: a brand default skips a
// question, and with no brand the chat asks the member to describe what they want. The copy rules of 10.7 hold for every
// string: fifth grade words, you and your, numerals, no dashes, and "hooks", never "openings".

// The last row of the brand card (5.2 C1): with no brand, the member describes what they want instead (C2).
export const BRAND_NONE = 'None, I will describe it';

// Questions every flow shares. The brand comes first on every card when the chat has none picked; the language only when
// the member did not write in the one they want. The project is never asked (C3): it is named for them.
export const SHARED = {
  brand: { key: 'brand', ask: 'Which brand is this for?', choices: [], recommended: null, rows: `one row per brand, its name and its store link when it has one, then "${BRAND_NONE}" last`, skip: 'the chat has a brand picked, or the member has exactly one (use it and say so)' },
  describe: { key: 'describe', ask: 'Describe what you want to make', choices: [], recommended: null, rows: 'none: a typed row, and they may paste a link or add a product photo', skip: 'the member has a brand' },
  language: { key: 'language', ask: 'Which language?', choices: ['The one I am writing in', 'English', 'Spanish', 'Portuguese', 'Another one'], recommended: 0, skip: 'the member wrote in the language they want' },
  project: { key: 'project', ask: 'Which project should it be saved in?', choices: ['A new project named for me', 'One I already have'], recommended: 0, skip: 'always on the first card: the project is named for them and shown in the summary' },
};

// Row sets used by more than one flow.
const SHAPES = ['9:16 for a story or reel', '4:5 for the feed', '1:1 for a square post', '16:9 wide'];
const SIZES_IMAGE = ['4:5 for the feed', '9:16 for a story or reel', '1:1 for a square post'];
const MUSIC = ['No music', 'Music under the voice'];
const HOOKS = ['1', '2', '3', '5'];
// The ad styles where a person talks to the camera (the make and places rows are theirs, 15.3).
export const TALKING_STYLES = ['ugc', 'talking-head', 'authority', 'podcast', 'vsl'];

export const FLOWS = {
  image: [
    { key: 'shows', ask: 'What should the picture show?', choices: [], recommended: null, rows: '3 plain scenes guessed from the brand (the main product in a plain scene first)', skip: 'the member described the scene' },
    { key: 'product_photo', ask: 'Start from your product photo?', choices: ['Yes, use my product photo', 'No photo, make it up'], recommended: 0, skip: 'the brand has a photo: use it and say so in one line; a drawing, 3D or cartoon ask has none' },
    { key: 'style', ask: 'What kind of picture?', choices: ['Native image: a real phone photo in natural light', 'Studio photo: clean and sharp like a catalog', 'Natural iPhone: a quick casual snap'], recommended: 0, skip: 'the ask makes it clear, or it is a drawing, 3D or cartoon' },
    { key: 'size', ask: 'Where will it be seen?', choices: SIZES_IMAGE, recommended: 0, skip: 'the ask says where it runs' },
    { key: 'how_many', ask: 'How many pictures?', choices: ['1', '2', '3', '4'], recommended: 0, skip: 'the ask says a number (they may type any number; each extra is the same price again)' },
    { key: 'words', ask: 'Any words on the picture?', choices: ['No words'], recommended: 0, skip: 'no text was asked for (an optional row)' },
  ],
  video: [
    { key: 'start', ask: 'Start from a picture, or from words?', choices: ['My product photo', 'A picture made here', 'Words only'], recommended: 0, skip: 'no brand photo and nothing made here: words only' },
    { key: 'happens', ask: 'What happens in the clip?', choices: [], recommended: null, rows: '3 short actions guessed from the brand', skip: 'the ask names it' },
    { key: 'speech', ask: 'Does anyone speak?', choices: ['No one speaks', 'Someone says a line (type it)'], recommended: 0, skip: 'the ask has a quoted line' },
    { key: 'length', ask: 'How long?', choices: ['About 5 seconds', 'About 8 seconds, the usual', 'About 10 seconds'], recommended: 1, skip: 'the ask names a length' },
    { key: 'size', ask: 'Where will it be seen?', choices: ['9:16 for a story or reel', '16:9 wide', '1:1 for a square post'], recommended: 0, skip: 'the ask names it' },
    { key: 'how_many', ask: 'How many clips?', choices: ['1', '2', '3', '4'], recommended: 0, skip: 'the ask says a number' },
  ],
  audio: [
    { key: 'kind', ask: 'What do you want?', choices: ['A voiceover', 'A song with words', 'Music with no singing'], recommended: 1, skip: 'the ask says it' },
    { key: 'how_many', ask: 'How many takes?', choices: ['1', '2', '3'], recommended: 0, skip: 'the ask says a number' },
    { key: 'script', ask: 'What are the exact words?', choices: [], recommended: null, waits: 'kind', skip: 'the kind is not a voiceover' },
    { key: 'voice', ask: 'Which voice?', choices: [], recommended: null, waits: 'kind', rows: '3 voices from list_voices by how they sound, the best fit first', skip: 'the kind is not a voiceover' },
    { key: 'about', ask: 'What is the song about?', choices: [], recommended: null, waits: 'kind', skip: 'not a song with words, or the member gave lyrics' },
    { key: 'lyrics', ask: 'Your own lyrics?', choices: ['Write them for me', 'I have lyrics (paste them)'], recommended: 0, waits: 'kind', skip: 'not a song with words' },
    { key: 'music_style', ask: 'What music style?', choices: ['Slow gospel', 'Upbeat pop', 'Calm acoustic', 'Hip hop beat'], recommended: 1, waits: 'kind', skip: 'a voiceover, or the style was named' },
    { key: 'singer', ask: 'Who sings?', choices: ['A woman', 'A man', 'Either'], recommended: 2, waits: 'kind', skip: 'music only or a voiceover' },
    { key: 'song_length', ask: 'How long should the song run?', choices: ['Auto', '30 seconds', '60 seconds', '120 seconds'], recommended: 0, waits: 'kind', skip: 'a voiceover (priced by its words)' },
  ],
  // The whole ad (5.6): the first card holds what waits on nothing; the style's own card (styleCard) adds the hooks, the
  // length and the talking rows, whose rows depend on the style; the clip quality, the voice and the clips to reuse wait
  // on the saved plan and go on the spend card.
  ad: [
    { key: 'style', ask: 'What style of ad?', choices: ['Animated', 'Hand-drawn Stories', '3D Explainer', 'Authority figure', 'Drama', 'Podcast and Interview', 'Singing', 'Talking Head', 'UGC', 'Voiceover with B-roll', 'VSL', 'Organic', 'Other'], recommended: 8, skip: 'the member named one (lead with the one that fits the brand, as show_options with a line each)' },
    { key: 'product_photo', ask: 'Which product photo?', choices: ['The first photo on my brand', 'I will add one'], recommended: 0, skip: 'the brand has photos: use the first and say so' },
    // Round 5 C5: two rows. "I have my own" means they paste it in the chat or attach a PDF or TXT with the bar's paperclip.
    { key: 'script', ask: 'How should we write the script?', choices: ['Write it for me from my brand', 'I have my own (paste it or upload it)'], recommended: 0, skip: 'the member pasted a script (keep their words exact)' },
    { key: 'shape', ask: 'What shape?', choices: SHAPES, recommended: 0, skip: 'the ask or the brand says where it runs' },
    { key: 'language', ask: 'Which language?', choices: SHARED.language.choices, recommended: 0, skip: 'the member wrote in the language they want' },
    { key: 'characters', ask: 'Use a saved person?', choices: ['No, a new person', 'One of my saved people'], recommended: 0, skip: 'the member has no saved people (list_characters)' },
    { key: 'reference', ask: 'Do you have a winning ad to copy?', choices: ['No', 'Yes, I will paste a link or a file'], recommended: 0, skip: 'an optional row; a remake of a whole ad is the swipe flow' },
    { key: 'idea', ask: 'Anything else about the idea?', choices: ['Nothing else'], recommended: 0, skip: 'an optional row' },
    { key: 'hooks', ask: 'How many hooks? Each hook is its own whole ad', choices: HOOKS, recommended: 0, waits: 'style', skip: 'the ask names a number; each extra hook is a whole ad at the same price again' },
    { key: 'length', ask: 'How long should each ad run?', choices: ['As long as the script runs', '15 seconds', '30 seconds', '60 seconds'], recommended: 0, waits: 'style', skip: 'the style has its own length rows (singing, vsl, organic)' },
    { key: 'make', ask: 'Just the person talking, or talking with extra footage cut in?', choices: ['Talking with extra footage', 'Talking only'], recommended: 0, waits: 'style', styles: TALKING_STYLES, skip: 'the style is not a talking style' },
    { key: 'places', ask: 'One place all the way, or different places?', choices: ['One place', 'Different places'], recommended: 0, waits: 'style', styles: TALKING_STYLES, skip: 'the style is not a talking style' },
    { key: 'speech', ask: 'Who speaks?', choices: ['A narrator', 'The character itself'], recommended: 0, waits: 'style', styles: ['animation'], skip: 'the style is not animation' },
    { key: 'quality', ask: 'Which quality for the clips?', choices: [], recommended: null, waits: 'plan', rows: 'up to 3 clip models from list_models with their price difference, and no pick of yours', skip: 'never' },
    { key: 'voice', ask: 'Which voice, or what song style?', choices: [], recommended: null, waits: 'plan', rows: 'the voices from list_voices by how they sound, or the song styles, and no pick of yours', skip: 'the plan has no voiceover or song' },
    { key: 'reuse', ask: 'Which clips should the ad reuse?', choices: ['None, make them all new'], recommended: 0, waits: 'plan', skip: 'no project with clips was picked for the plan' },
  ],
  // The remake (5.7): the winning ad comes in first; its own hooks, length, shape and language are read from it and offered
  // as the picks on the second card (SW8).
  swipe: [
    { key: 'ad_link', ask: 'Where is the winning ad?', choices: ['I will paste a link', 'I will upload the file', 'One already in my Swipe Files'], recommended: 0, skip: 'the ask has a link or a file' },
    { key: 'swipe_file', ask: 'Which Swipe File should it go in?', choices: ['The last one I used', 'A new file named for my brand'], recommended: 0, skip: 'the member has no files (make one quietly and say so)' },
    { key: 'angle', ask: 'What angle should it use? An angle is the one reason the ad gives to buy', choices: [], recommended: null, rows: '3 plain angles guessed from the brand', skip: 'the ask names one' },
    { key: 'who', ask: 'Who does it talk to?', choices: [], recommended: null, rows: '3 buyers guessed from the brand', skip: 'the ask names them' },
    { key: 'broll', ask: 'Use the footage your brand already has?', choices: ['Yes, use my footage', 'No, make new clips'], recommended: 0, skip: 'the brand has no footage' },
    { key: 'closeness', ask: 'How close should it stay to the winning ad?', choices: ['Very close', 'Same idea, new story'], recommended: 0 },
    { key: 'hooks', ask: 'How many hooks? Each hook is its own whole ad', choices: HOOKS, recommended: 0, waits: 'ad_link', skip: 'the ask names a number' },
    { key: 'length', ask: 'How long should each ad run?', choices: ['As long as the winning ad', '15 seconds', '30 seconds', '60 seconds'], recommended: 0, waits: 'ad_link', skip: 'the ask names a length (the winning ad\'s own length is your pick when it is readable)' },
    { key: 'shape', ask: 'What shape?', choices: SHAPES, recommended: 0, waits: 'ad_link', skip: 'the ask names it (the winning ad\'s own shape is your pick when it is readable)' },
    { key: 'language', ask: 'Which language?', choices: SHARED.language.choices, recommended: 0, waits: 'ad_link', skip: 'the member wrote in the language they want (the winning ad\'s own language is your pick when it is readable)' },
  ],
  // The realistic UGC ad (5.8): the face check comes right after the video lands and before anything is priced.
  'ugc-real': [
    { key: 'mode', ask: 'New clips only, or open with a part of the real video?', choices: ['All new clips (the usual)', 'Keep the real opening, face swapped'], recommended: 0 },
    { key: 'video', ask: 'Where is the real UGC video?', choices: ['I will upload it', 'I will paste a link (TikTok, Instagram or YouTube)'], recommended: 0, skip: 'the ask has it (an upload card)' },
    { key: 'face', ask: 'Whose face should the ad show?', choices: ['One of my saved people', 'I will upload a photo', 'Cut a face from the video'], recommended: 0, skip: 'the member has no saved people: start on the upload row' },
    { key: 'product', ask: 'Which product?', choices: ['The first product on my brand', 'A different one', 'No product (an app, a service, a course)'], recommended: 0, skip: 'the brand has one product: use it and say so' },
    { key: 'face_check', ask: 'Does the video clearly show one person\'s face?', choices: ['Yes, one face', 'No, or more than one'], recommended: 0, waits: 'upload', skip: 'the app read the video and found one face (show_ugc_ad says so)' },
    { key: 'cut_point', ask: 'Where does the real opening end?', choices: [], recommended: null, waits: 'upload', rows: 'the cut points the app lists once the video is read', skip: 'the mode is all new' },
    { key: 'script', ask: 'The script', choices: ['Write it for me', 'I will type it'], recommended: 0, waits: 'product', skip: 'the member pasted it' },
  ],
  edit: [
    { key: 'project', ask: 'Which project are the clips in?', choices: ['The one the clips were just made in', 'Another project'], recommended: 0, skip: 'the clips name it, or the ask does' },
    { key: 'clips', ask: 'Which clips?', choices: ['The ones just made', 'Pick from a project', 'I will upload them'], recommended: 0, skip: 'the ask names them' },
    { key: 'style', ask: 'What style should the ads be cut in?', choices: [], recommended: null, rows: 'the styles from list_edit_recipes, the one that fits the clips first', skip: 'the member named one' },
    { key: 'how_many', ask: 'How many ads, from which hooks?', choices: ['One ad per hook, in order'], recommended: 0, skip: 'the ask says it' },
    { key: 'shape', ask: 'What shape?', choices: SHAPES, recommended: 0, skip: 'the clips fix it' },
    { key: 'music', ask: 'Music or none?', choices: MUSIC, recommended: 0, waits: 'style', skip: 'the style has its own music rule' },
    { key: 'captions', ask: 'Captions or none?', choices: ['Captions', 'No captions'], recommended: 0, waits: 'style', skip: 'the style has its own captions rule' },
    { key: 'hook_text', ask: 'Words on screen for the opening?', choices: ['No words on screen', 'Yes, write them'], recommended: 0, waits: 'style', skip: 'the style has its own rule' },
  ],
  uploader: [
    { key: 'ads', ask: 'Which ads go in?', choices: ['The finished ads from this project', 'Finished clips', 'Some of them (I will say which)'], recommended: 0, skip: 'the ask names them' },
    { key: 'account', ask: 'Which ad account?', choices: [], recommended: null, rows: 'the accounts from get_uploader', skip: 'one account, or the one in their settings' },
    { key: 'campaign', ask: 'A new campaign, or one you already run?', choices: ['A new campaign', 'One I already run'], recommended: 0, skip: 'the ask names one' },
    { key: 'budget_kind', ask: 'One budget for the whole campaign, or one for each ad set?', choices: ['One budget for all', 'A budget for each ad set'], recommended: 0, skip: 'an existing campaign fixes it' },
    { key: 'budget', ask: 'What daily budget?', choices: [], recommended: null, rows: 'none: it is typed, never guessed', skip: 'never' },
    { key: 'country', ask: 'Where are the ads shown?', choices: [], recommended: null, rows: 'the account\'s usual countries', skip: 'the account has a country' },
    { key: 'link', ask: 'Which link should every ad open?', choices: ['My store link from the brand'], recommended: 0, skip: 'the brand has a link' },
    { key: 'words', ask: 'Who writes the words (primary text, headline)?', choices: ['Write them from my brand', 'I will type them'], recommended: 0, waits: 'ads' },
    { key: 'button', ask: 'Which button?', choices: ['Shop Now', 'Learn More', 'Order Now', 'Sign Up'], recommended: 0, waits: 'ads' },
  ],
};

// The questions each ad style adds (15.3; the "What to ask for this style" part of each ad concept skill), asked on the
// card after the style is known. Shared rows (the voice, music, captions, hook text, the length) are asked once, never
// twice: a key the first card already answered is left off, and a style that lists its own `hooks` or `length` rows takes
// the ad flow's row's place (styleCard).
export const STYLE_QUESTIONS = {
  animation: [
    { key: 'form', ask: 'Which form?', choices: ['Pixar style people', 'A talking body part', 'A cartoon doctor in the corner', 'A skeleton explainer', 'A 2D comic', 'The long revenge story'], recommended: 0 },
    { key: 'dimension', ask: '3D or 2D?', choices: ['3D', '2D'], recommended: 0, skip: 'the form fixes it' },
    { key: 'voice_kind', ask: 'Whose voice tells it?', choices: ['A man', 'A woman', 'The character'], recommended: 0 },
    { key: 'music', ask: 'Music or none?', choices: MUSIC, recommended: 0 },
  ],
  'hand-drawn': [
    { key: 'motion', ask: 'Do the pictures move or hold still?', choices: ['Slow zoom or pan', 'Held still'], recommended: 0 },
    { key: 'mascot', ask: 'Include the mascot guide?', choices: ['Story characters only', 'Add the mascot'], recommended: 0 },
    { key: 'offer_words', ask: 'The offer, guarantee and scarcity words', choices: ['Take them from my brand'], recommended: 0, skip: 'the script holds them' },
    { key: 'voice_kind', ask: 'The voice and the read', choices: ['A man, calm', 'A man, fast', 'A woman, calm', 'A woman, fast'], recommended: 0 },
  ],
  '3d-explainer': [
    { key: 'form', ask: 'Which form?', choices: ['How it works', 'Invention walkthrough', 'What if'], recommended: 0 },
    { key: 'offer_words', ask: 'The offer and guarantee words', choices: ['Take them from my brand'], recommended: 0 },
    { key: 'setting', ask: 'Blue studio only, or one real setting?', choices: ['Blue studio only', 'A bathroom', 'A store', 'Your own'], recommended: 0 },
    { key: 'grid', ask: 'Grid floor on or off?', choices: ['Off', 'On'], recommended: 0 },
    { key: 'voice_kind', ask: "A man's voice or a woman's?", choices: ['A man', 'A woman'], recommended: 0 },
  ],
  authority: [
    { key: 'expert', ask: 'Who is the expert, and what credential shows?', choices: ['Doctor', 'Nurse', 'Pastor', 'Scientist'], recommended: 0 },
    { key: 'footage', ask: 'Real footage or AI?', choices: ['AI made', 'My own footage'], recommended: 0 },
    { key: 'pace', ask: 'Slow professor pace or fast clinic montage?', choices: ['Slow', 'Fast'], recommended: 0 },
    { key: 'hook_text', ask: 'Words on screen for the opening?', choices: ['No', 'Yes, I will type them'], recommended: 0 },
  ],
  drama: [
    { key: 'look', ask: 'Live action or 3D animated?', choices: ['Live action', '3D animated'], recommended: 0 },
    { key: 'extreme', ask: 'How far may the first moment go?', choices: ['Mild', 'Sharp', 'As cruel as the winning ads'], recommended: 1 },
    { key: 'cast', ask: 'Who are the main characters and the mentor?', choices: [], recommended: null, rows: 'a cast guessed from the buyer', skip: 'saved people were picked' },
    { key: 'place', ask: 'Where does it take place?', choices: ['A home', 'A gala', 'A clinic'], recommended: 0 },
    { key: 'reference', ask: 'A winning drama ad to model it on?', choices: ['No', 'Yes, I will paste a link or a file'], recommended: 0 },
  ],
  podcast: [
    { key: 'set', ask: 'A seated podcast or a street interview?', choices: ['Seated podcast', 'Street interview'], recommended: 0 },
    { key: 'cast', ask: 'Who is the host and who is the guest?', choices: [], recommended: null, rows: 'the host is the skeptic, the guest is like the buyer', skip: 'saved people were picked' },
    { key: 'music', ask: 'Music or none?', choices: MUSIC, recommended: 0 },
  ],
  singing: [
    { key: 'mode', ask: 'Rapped or talk sung over a beat, or sung with a melody?', choices: ['Talk sung over a beat', 'Sung with a melody'], recommended: 0 },
    { key: 'genre', ask: 'Which genre?', choices: [], recommended: null, rows: '3 genres that fit the buyer, your guess first' },
    { key: 'singer', ask: 'A man or a woman singing?', choices: ['A man', 'A woman'], recommended: null },
    { key: 'length', ask: 'How long does the song ad run?', choices: ['1 minute', '3 minutes', '5 minutes'], recommended: 1 },
    { key: 'look', ask: 'The animated look', choices: ['Pixar style', '2D', '3D explainer'], recommended: 0 },
  ],
  'talking-head': [
    { key: 'presenter', ask: 'Who is the presenter?', choices: ['The founder', 'An AI expert', 'An elder', 'Your own'], recommended: 0 },
    { key: 'layout', ask: 'Fill the frame, or a cut out in the corner over footage?', choices: ['Fill the frame', 'Corner cut out'], recommended: 0 },
    { key: 'music', ask: 'Music or none?', choices: MUSIC, recommended: 0 },
  ],
  ugc: [
    { key: 'cut', ask: 'One take with jump cuts, or a montage of creators?', choices: ['One take with jump cuts', 'Voice over a creator montage'], recommended: 0 },
    { key: 'creator', ask: 'Who is the creator?', choices: [], recommended: null, rows: 'a creator guessed from the buyer', skip: 'saved people were picked' },
    { key: 'captions', ask: 'Captions or none?', choices: ['Captions', 'No captions'], recommended: 0 },
    { key: 'hook_text', ask: 'Words on screen for the opening?', choices: ['No', 'Yes, I will type them'], recommended: 0 },
  ],
  'voiceover-broll': [
    { key: 'voice_kind', ask: 'Whose voice?', choices: ['A man', 'A woman'], recommended: 0 },
    { key: 'footage', ask: 'Real footage or 3D renders for the cause?', choices: ['Real footage', '3D renders', 'A mix'], recommended: 0 },
    { key: 'music', ask: 'Music or none?', choices: MUSIC, recommended: 0 },
    { key: 'talker', ask: 'Does a talker stand in the corner?', choices: ['No', 'Yes'], recommended: 0 },
  ],
  vsl: [
    { key: 'length', ask: 'How long does it run?', choices: ['2 minutes', '3 minutes', '5 minutes'], recommended: 1 },
    { key: 'presenter', ask: 'A presenter on camera, or a voice only?', choices: ['Voice only', 'Presenter on camera'], recommended: 0 },
    { key: 'headline', ask: 'The headline', choices: ['Write it for me'], recommended: 0 },
    { key: 'enemy', ask: 'The enemy it names before the reveal', choices: [], recommended: null, rows: '3 guesses from the brand brief' },
  ],
  organic: [
    { key: 'hook_kind', ask: 'What kind of hook picture?', choices: [], recommended: null, rows: 'the hook kinds the guide lists, the best fit first' },
    { key: 'hooks', ask: 'How many hooks? Each hook is its own video', choices: ['3', '5', '10'], recommended: 0 },
    { key: 'length', ask: 'How long?', choices: ['8 seconds', '10 seconds', '15 seconds', '20 seconds'], recommended: 1 },
    { key: 'song', ask: 'The song', choices: ['Pick one for me', 'I will upload or paste one'], recommended: 0 },
    { key: 'cta', ask: 'The word to comment', choices: ['No comment word'], recommended: 0 },
    { key: 'ending', ask: 'The ending', choices: ['End on the payoff and loop', 'End on a call to action'], recommended: 0 },
  ],
  other: [
    { key: 'format', ask: 'Describe the format that makes the ad work', choices: [], recommended: null, skip: 'a winning ad is attached (it is the guide)' },
  ],
};

// The asks with no flow (5.10 to 5.13, router rule 8): one card each, then back to the step the member was on. The fork
// cards decide a flow before it is pinned (5.8): a plain "UGC ad", and a TikTok, Instagram or YouTube link whose use is unclear.
export const NO_FLOW = {
  upscale: [
    { key: 'target', ask: 'What should I make sharper?', choices: ['The last thing I made'], recommended: 0, rows: 'the last few things made, newest first', skip: 'the ask names it' },
    { key: 'factor', ask: 'How much bigger?', choices: ['2x', '4x'], recommended: 0, skip: 'it is a video (the size row asks instead), or the upscaler takes no factor' },
    { key: 'video_size', ask: 'Which size for the video?', choices: ['1080p', '2K', '4K'], recommended: 0, skip: 'it is a picture (each size has its own price per second: say it)' },
  ],
  fix: [
    { key: 'wrong', ask: 'What is wrong with it?', choices: ['The hands or fingers', 'The product looks wrong', 'The words are wrong', 'Something floats or changes shape'], recommended: null, skip: 'the ask says it' },
    { key: 'where', ask: 'Which part, or which second?', choices: ['The whole thing'], recommended: 0, skip: 'the ask says it' },
    { key: 'again', ask: 'The same again, or change something?', choices: ['The same again, a new try', 'Change something (type it)'], recommended: 0, skip: 'the ask says it' },
  ],
  character: [
    { key: 'person', ask: 'Which person do you mean?', choices: ['A new one from this clip or picture'], recommended: 0, rows: 'one row per saved person from list_characters, the one the open flow uses first', skip: 'the ask names them' },
    { key: 'person_name', ask: 'What should I call them?', choices: [], recommended: null, rows: 'one guess from the brand or the clip, for example "Stillhand founder"' },
  ],
  swipe_files: [
    { key: 'file', ask: 'Which Swipe File?', choices: ['A new one'], recommended: 0, rows: 'one row per file from list_swipe_files, the last used first', skip: 'the ask names it' },
    { key: 'file_name', ask: 'New name for it?', choices: [], recommended: null, rows: 'the old name, pre filled', skip: 'it is not a rename' },
    { key: 'sharing', ask: 'Share it, or stop sharing?', choices: ['Share it (I will show the link)', 'Stop sharing'], recommended: null, skip: 'it is not about sharing' },
  ],
  brand: [
    { key: 'store_link', ask: 'What is your store link?', choices: [], recommended: null, rows: 'none: typed; say the link back in one line, then fill the brand from it', skip: 'the ask has the link' },
  ],
  ugc_fork: [
    { key: 'ugc_kind', ask: 'Which kind of UGC ad?', choices: ['From a real video of a person', 'Made from scratch by AI, UGC style'], recommended: 0 },
  ],
  link_fork: [
    { key: 'link_use', ask: 'What is this video for?', choices: ['Remake this ad for my brand', 'Use it as my own UGC video'], recommended: 0 },
  ],
  photo_fork: [
    { key: 'photo_use', ask: 'What is this picture for?', choices: ['It is my product photo', 'It is a look to copy'], recommended: 0 },
  ],
  // A new account with no brand (round 5, C6): the first card offers to make one from the store link (the existing
  // brand-from-link setup, fill_brand_from_link) before any flow question; "Surprise me" with no brand walks in here too.
  no_brand: [
    { key: 'brand_setup', ask: 'Set up your brand first? I read your store and fill it in for you', choices: ['Create my brand from my store link', 'No brand, I will describe it'], recommended: 0 },
  ],
};

// The ad style rows (FLOWS.ad `style`) by the ad concept each one is (a STYLE_QUESTIONS key), so the chat's style card and
// the connector's workflow tool (worker/mcp-workflow-tools.js) open the same card from the same row.
export const AD_STYLE_IDS = {
  'Animated': 'animation', 'Hand-drawn Stories': 'hand-drawn', '3D Explainer': '3d-explainer', 'Authority figure': 'authority', 'Drama': 'drama',
  'Podcast and Interview': 'podcast', 'Singing': 'singing', 'Talking Head': 'talking-head', 'UGC': 'ugc', 'Voiceover with B-roll': 'voiceover-broll',
  'VSL': 'vsl', 'Organic': 'organic', 'Other': 'other',
};
// The style id an answer names: the row's words, the id itself, or a word of the row ("animated", "talking head"); null when none.
export function styleIdOf(answer) {
  const a = String(answer ?? '').trim().toLowerCase();
  if (!a) return null;
  if (STYLE_QUESTIONS[a]) return a;
  for (const [label, id] of Object.entries(AD_STYLE_IDS)) if (label.toLowerCase() === a) return id;
  for (const [label, id] of Object.entries(AD_STYLE_IDS)) if (a.includes(label.toLowerCase()) || a.replace(/[^a-z0-9]+/g, '-').includes(id)) return id;
  return null;
}

export const FLOW_IDS = Object.keys(FLOWS);
export const STYLE_IDS = Object.keys(STYLE_QUESTIONS);
export const NO_FLOW_IDS = Object.keys(NO_FLOW);

// The questions of a flow, of a style's own card, or of an ask with no flow.
export const flowQuestions = (flow) => FLOWS[flow] || [];
export const styleQuestions = (style) => STYLE_QUESTIONS[style] || [];
export const noFlowQuestions = (id) => NO_FLOW[id] || [];
// The ones that wait on nothing: they go on the first card together, never one a turn.
export const noWait = (list) => (Array.isArray(list) ? list : flowQuestions(list)).filter((q) => !q.waits);
export const flowKeys = (flow) => flowQuestions(flow).map((q) => q.key);

// The ad's second card, once the style is known (5.6 card C, 15.3): the style's own questions, then the ad rows that wait on
// the style and are for this style (the hooks, the length, the talking rows), less any key the style lists itself (a
// singing, VSL or organic ad has its own length rows). One card, unique keys.
export function styleCard(style) {
  const own = styleQuestions(style);
  const keys = new Set(own.map((q) => q.key));
  const more = flowQuestions('ad').filter((q) => q.waits === 'style' && (!q.styles || q.styles.includes(style)) && !keys.has(q.key));
  return [...own, ...more];
}

// The arguments of one ask_many call for a list of questions, less the keys already answered or skipped.
export function askManyFor(list, skip = []) {
  const left = (Array.isArray(list) ? list : noWait(list)).filter((q) => !skip.includes(q.key));
  return { questions: left.map((q) => ({ key: q.key, question: q.ask, choices: [...q.choices], ...(q.recommended != null ? { recommended: q.recommended } : {}) })) };
}

// The lines a playbook prints for its questions: the key, the question, the rows with your pick (or how to make the rows),
// when it is skipped and what it waits on, so the model writes the same keys the connector and the already answered block use.
const waitsOn = (w) => (w === 'plan' ? 'the saved plan' : w === 'upload' ? 'the upload' : w === 'style' ? 'the style (ask it on the style\'s card)' : `the ${w} answer`);
export function questionLines(list) {
  return (Array.isArray(list) ? list : flowQuestions(list)).map((q, i) => {
    const rows = q.choices.length
      ? ` Rows: ${q.choices.join(' | ')}${q.recommended != null ? ` (your pick: ${q.choices[q.recommended]})` : ''}${q.rows ? `, plus ${q.rows}` : ''}.`
      : ` Typed${q.rows ? `; rows: ${q.rows}` : ', or rows you guess'}.`;
    const waits = q.waits ? ` Waits on ${waitsOn(q.waits)}.` : '';
    const skip = q.skip ? ` Skip when ${q.skip}.` : '';
    return `${i + 1}. ${q.key}: ${q.ask}${rows}${waits}${skip}`;
  }).join('\n');
}

// The name a project or a chat gets without asking (5.2 C3): the brand, what it is, and the day, "Stillhand picture, Dec 8".
const KIND_WORDS = { image: 'picture', video: 'clip', audio: 'song', ad: 'ad', swipe: 'remake', 'ugc-real': 'UGC ad', edit: 'ads', uploader: 'ads' };
export function autoName(brand, kind, when = new Date()) {
  const day = when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const what = KIND_WORDS[kind] || (typeof kind === 'string' && kind.trim()) || 'project';
  return `${brand ? `${String(brand).trim()} ` : ''}${what}, ${day}`.slice(0, 80);
}
