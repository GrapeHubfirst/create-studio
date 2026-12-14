// The tutorial's steps (memo create-studio-ad-uploader, Part 2). A tab's steps are split into parts, each tied to a screen.
// A part starts once its first step's target is on screen, and each part is remembered on its own, so a step that needs
// a screen that isn't open yet (a project, a finished image, an ad in the list) waits for it instead of breaking.
// `before` names something the page does first (uploader.js listens for it), for steps behind a click.
import { LIMITS } from './edit-spec.js';

export const TOUR = {
  image: [
    { part: 'image', target: ['.tab[data-tab="image"]', '.tab-trigger[data-group="create"]'], title: 'The Image tab', text: 'Create generated images and download them completely clean.' },
    { part: 'image', target: '.prompt-wrap', title: 'The prompt bar', text: 'Describe the image you want here, in your own words.' },
    { part: 'image', target: '[data-control="skills"]', title: 'Trained prompt skills', text: 'Your AI agent has our prompt skills for realistic and animated images. Click here to see them and copy the words to ask for one.' },
    { part: 'image', target: '.refs', title: 'Reference images', text: 'Add images for the model to work from. Type @ in your prompt to point at one.' },
    { part: 'image', target: '[data-control="model"]', title: 'Pick a model', text: 'Each model has its own look and price. Pick the one that fits this image.' },
    { part: 'image', target: ['[data-control="ratio"]', '[data-control="resolution"]'], title: 'Ratio and resolution', text: 'Ratio sets the shape of the image. Resolution sets how sharp it is.' },
    { part: 'image', target: '[data-control="style"]', title: 'The 3 styles', text: 'Native image looks like a real photo from a phone. Studio photo looks like a clean product photo. Natural iPhone looks like a quick, casual iPhone photo. Pick None to use your prompt as typed.' },
    { part: 'image', target: '.generate', title: 'Make', text: 'Press Make to start. Your images land in this tab and in your Library.' },
    { part: 'image-download', target: '.tile[data-state="success"]', title: 'Download', text: 'Click the download arrow on a finished image. Your download comes out with the AI tags removed.' },
  ],
  audio: [
    { part: 'audio', target: ['.tab[data-tab="audio"]', '.tab-trigger[data-group="create"]'], title: 'The Audio tab', text: 'Make songs and voiceovers for your ads. They land here and in your Library, and they go straight into Video Editing.' },
    { part: 'audio', target: '[data-control="type"]', title: 'Song or voiceover', text: 'Pick Song to make music with Suno, or Voiceover to read your script in an ElevenLabs voice.' },
    { part: 'audio', target: '.prompt-wrap', title: 'The prompt bar', text: 'For a song, describe it or paste your lyrics. For a voiceover, paste the exact words you want read.' },
    { part: 'audio', target: '[data-control="model"]', title: 'Pick a model', text: 'Each model has its own sound and price. Suno gives you 2 versions of every song.' },
    { part: 'audio', target: '[data-control="lyrics"]', title: 'Lyrics', text: 'Let Suno write the words, paste your own, or pick No vocals for music only.' },
    { part: 'audio', target: '.generate', title: 'Make', text: 'Press Make to start. A song takes about half a minute.' },
    { part: 'audio-download', target: '.tile[data-state="success"]', title: 'Play and download', text: 'Press play to hear it. The download comes out with its tags removed.' },
  ],
  plan: [
    { part: 'plan', target: '#plan-script', title: 'Your script', text: 'Drop your script here as a PDF, TXT or MD file, or paste it. Add your idea underneath if you have one.' },
    { part: 'plan', target: '#plan-styles', title: 'The 13 ad types', text: 'Pick the kind of ad you want. Each one is trained on winning ads, and it decides which steps your plan has.' },
    { part: 'plan', target: '#plan-go', title: 'Plan my ad', text: 'This is free. Your AI agent reads your script and plans every scene, so make sure it is connected.' },
  ],
  edit: [
    { part: 'edit', target: ['.tab[data-tab="edit"]', '.tab-trigger[data-group="ads"]'], title: 'Video Editing', text: 'This is where your clips become finished ads.' },
    { part: 'edit', target: '#edit-new', title: 'New project', text: 'Name a project to start. Open it and the tour picks up from there.' },
    { part: 'edit-project', target: '#edit-bin-drop', title: 'Your clips', text: `Put everything for your ads here: clips, songs, photos, B-roll and your script. Files can be up to ${LIMITS.uploadCapText} each.` },
    { part: 'edit-project', target: '#edit-styles', title: 'The 13 editing styles', text: 'Each style is trained on winning ads. Pick one, or let your AI agent decide.' },
    { part: 'edit-project', target: '#edit-note', title: 'What do you want made?', text: 'Say what you want in plain words, like one ad per hook. Use the names of your clips to point at a file.' },
    { part: 'edit-project', target: '#edit-more', title: 'Captions, Hook text and Real camera look', text: 'Open More choices to pick a caption look and a hook text look, and to turn the real camera look on or off. All of it is optional.' },
    { part: 'edit-project', target: '#edit-make', title: 'Make ads', text: 'This sends your request to your AI agent, so make sure it is online. It reads your clips and builds your ads.' },
    { part: 'edit-project', target: '.edit-ads-head', title: 'Finished ads', text: 'Your ads show up here as they finish. Click Re-edit on any ad and say what to change, and your AI agent makes the next version.' },
  ],
  uploader: [
    { part: 'uploader', target: ['.tab[data-tab="uploader"]', '.tab-trigger[data-group="ads"]'], title: 'The Ad Uploader', text: 'Set your finished ads up in Meta from here. You fill this in, your AI agent builds them in your own Meta account as drafts, and you publish them in Ads Manager.' },
    { part: 'uploader', target: '#up-view [data-view="connect"]', title: 'Connect', text: 'Start here. Add Meta\'s connector to your AI agent, then load your ad accounts, Pages and pixels.' },
    { part: 'uploader', target: '#up-view [data-view="settings"]', title: 'Settings', text: 'Set these once per ad account: your Page, Instagram, EU names, pixel, attribution, placements and creative enhancements.' },
    { part: 'uploader', target: '#up-campaign-block', before: 'uploader:upload', title: 'Campaign', text: 'Pick an active campaign, or click New campaign and fill in its name and budget.' },
    { part: 'uploader', target: '#up-groups', before: 'uploader:upload', title: 'Ad set', text: 'Click Create Ad Set, then drag your ads into it and up or down to order them. Settings on a new ad set picks its audience. Make a new ad set or pick an active one, and add more with Create Ad Set.' },
    { part: 'uploader', target: '#up-url-block', before: 'uploader:upload', title: 'Website URL', text: 'Where people land when they click your ads. Every ad in this batch uses it.' },
    { part: 'uploader', target: '#up-drop', before: 'uploader:upload', title: 'The drop zone', text: `Drop your images and videos here, up to ${LIMITS.uploadCapText} each. Add one and the tour picks up from there.` },
    { part: 'uploader-ad', target: '.up-row', title: 'Write your copy', text: 'Double click an ad to write its primary text, headline, description and call to action. The small tags show which parts you filled in for each ad.' },
    { part: 'uploader-ad', target: '#up-copy', before: 'uploader:open-ad', title: 'Copy from and Copy to', text: 'Copy from fills this ad from another ad in the batch. Copy to sends the parts you pick to all your ads.' },
    { part: 'uploader-ad', target: '#up-schedule-block', before: 'uploader:close-ad', title: 'Schedule', text: 'Pick a date and time, or leave it empty. Your ads start once you publish them in Ads Manager, and with a time set they wait for that time.' },
    { part: 'uploader-ad', target: '#up-launch', before: 'uploader:close-ad', title: 'Send as drafts', text: 'This hands the batch to your AI agent, which sets the ads up in Meta as drafts. You see each ad\'s progress here, then you publish them in Ads Manager.' },
  ],
};

export const TOUR_PARTS = [...new Set(Object.values(TOUR).flat().map((s) => s.part))];

// The parts of a tab still to show, in order, with each one's place in the tab's full step count.
export function unseenParts(tab, seen = {}) {
  const steps = TOUR[tab] || [];
  const parts = [...new Set(steps.map((s) => s.part))];
  return parts.filter((p) => !seen[p]).map((part) => ({ part, first: steps.findIndex((s) => s.part === part), steps: steps.filter((s) => s.part === part), total: steps.length }));
}
