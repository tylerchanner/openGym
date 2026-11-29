# Nutrition: what leaves your server

The nutrition extension keeps everything in `./data/nutrition/<profile id>.sqlite` on your own
server. Only two features send anything anywhere, and only when you use them.

## The AI (only if an admin has set it up)

The AI uses the same provider and key as the AI Coach (Admin → AI Coach). The key stays on the
server and is never sent to the browser or the phone. If the Coach is not set up, nothing below
ever happens and the AI buttons do not appear.

| You do this | What is sent to the AI provider |
|---|---|
| Describe what you ate ("one scoop of my whey and 300 ml of milk") | Your sentence; up to about 30 of your saved foods whose names match words in it (name, brand, aliases, serving names, and no nutrition values); the names of your saved recipes; the names of foods in your recent meals |
| Photograph a label, pack, meal deal or supplement tub | The photos, downscaled on your phone to about 1280 px, plus any hint you typed |
| Photograph a plated meal | The photo and any text you typed |
| Create a recipe from a description | Your description and the matching saved foods, as above |
| Ask what to eat, with AI turned on for that request | Your question; the top 8 candidates the app ranked itself (names, kcal and protein per serving, minutes); your remaining calories and protein for the day; your food preferences (likes, dislikes, avoid) |
| Plan a week with AI | The dates; your saved recipe names with kcal and protein per serving; your targets; your preferences |

What is never sent: your food diary history, body weight, workouts, pantry quantities, account
details, or the whole food database.

Every number you see is calculated by the app from your saved values. The AI only says which
food you meant and how much. Text from your foods and requests is passed to the model as data,
inside clearly marked sections, and whatever comes back is checked against a fixed shape and
against your own food ids before anything is shown. The model cannot run queries, save anything
or change your data. You confirm every proposal, unless you turn on "Instant logging" in Food
settings: then an unambiguous entry made only of verified foods saves straight away, with an
Undo.

Each AI call leaves one line in a log on your server: the kind of request, whether it worked,
and a short error. There are no prompts, no photos and no answers in it. Lines older than 90
days are deleted. Photos sent for reading are not stored unless you attach them to a food
yourself, or turn on "Keep photos" in Food settings.

The provider's own retention rules apply to whatever it receives. Check your provider's terms
(Anthropic, OpenAI, Google or the endpoint you configured).

## Barcode lookup (Open Food Facts)

When a scanned barcode is not in your own database, the server asks Open Food Facts
(world.openfoodfacts.org) for that barcode. Only the number is sent, with a generic
`openGym-nutrition` user agent. Set `NUTRITION_OFF=off` to switch this lookup off. Results are
treated as unverified until you check them and save.

## Exports and backups

Exports and backups are downloads made for your own session only. They contain your food
diary, so store them as carefully as `./data` itself.
