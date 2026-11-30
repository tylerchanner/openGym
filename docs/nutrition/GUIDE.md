# Food: a user guide

The Food tab is your food diary, food database, recipes, pantry, meal plan, shopping lists
and insights. This guide covers what each part does, and a good order to set it up.

## 1. What the Food tab is

- **Where it is.** Food is a tab in the main menu. It only shows when your server has
  nutrition switched on (the admin can turn it off with `NUTRITION=off`).
- **What needs the server.** All of Food. A phone app running on its own, with no server,
  does not show it. Your data is kept in one file per profile, under `./data/nutrition/`.
- **What leaves your server.** Only two things, and only when you use them:
  1. **The AI**, if an admin has set it up under Admin, AI Coach. Without it, the AI buttons
     do not appear.
  2. **Barcode lookup**, which sends the barcode number to Open Food Facts.

Your diary history, body weight and workouts are never sent to the AI. The full list is in
[PRIVACY.md](PRIVACY.md).

The Food header has seven sections: **Today**, **Foods**, **Recipes**, **Pantry**, **Plan**,
**Shopping** and **Insights**. It also has two icons: the sparkles icon opens the Food
assistant, and the gear icon opens **Food settings**.

## 2. First-time setup

Open **Food settings** from the gear icon.

### Daily targets

1. Enter your calories, protein, carbs, fat and fibre. Leave a box empty to skip it.
2. Choose **Same every day**, or **Training and rest days** for a different set on each.
3. A training day is a day with a workout logged in openGym, or a routine planned for that
   weekday. Any other day is a rest day.
4. Leave **Add exercise calories to my allowance** off unless you want it. It is off by
   default, because workout calorie estimates are rough.

### Meals

Your diary has Breakfast, Lunch, Dinner, Snacks, Drinks and Supplements. Switch off the ones
you skip, such as breakfast. A meal with entries always shows. To add your own, such as
"Pre-workout", type its name under **Meals** and tap **Add**.

### Preferences

Used when you ask what to eat, and given to the AI if you turn it on for that request.

1. Set your **Goals**.
2. List **Foods you like**, **Foods you dislike** (for example onions) and **Foods to avoid**.
3. Add anything else, your usual **Meals a day**, and turn on **Favour high-protein
   suggestions** if you want protein to count for more.

### Pantry stock

Controls what logging does to your pantry.

- **Off** (the default): logging never touches the pantry.
- **Ask me**: after you log a food that is in the pantry, you choose whether to take it off
  the stock (**Update pantry**) or leave it (**Skip**).
- **Automatic**: logging takes it off by itself. Deleting the entry puts it back.

### Currency

Set your currency code (GBP by default). Tap **Save settings** when you finish.

## 3. Building your food database

### Typing a food in

1. Go to **Foods**, tap **Add a food**, then **Type it in**.
2. Enter the **Name**, and the **Brand** and **Shop** if you want them. The Shop field is
   useful for grouping shopping lists, so type where you buy it, such as Aldi.
3. Choose **Solid (g)** or **Liquid (ml)**, then enter the values per 100 g or ml from the
   pack.
4. **Leave a box empty if the pack does not say.** Empty means unknown, not zero. Totals
   that include an unknown value say they are at least that much.
5. Add **servings** for the portions you actually use, such as "1 scoop, 30 g" or "1 wrap,
   62 g". Tick **Weigh each time** for things you weigh on the day, such as rice.
6. Add **Pack size** and **Price per pack** if you want costs in lists and recipes.
7. Under **Other names (for search)**, add what you would type, such as "my whey".
8. Tick **Verified: I checked these values against the pack** only once every number is
   checked. Then tap **Save food**.

### Scanning a barcode

1. Tap **Scan barcode** on Today, or choose **Scan a barcode** under **Add a food**.
2. Use the camera, or type the number under the bars (8 to 13 digits), then tap **Look up**.
3. Your own foods are checked first.
4. Otherwise Open Food Facts is checked. The result is an **unverified draft**: check every
   value against the pack, then tap **Check and save**.
5. If nothing is found, tap **Enter it by hand** or **Photograph the label**.

### Photographing a label

This needs the AI, with a model that can read pictures.

1. Tap **Photograph a label**, then **Take a photo** or **Choose photos**. Use up to four
   photos: the nutrition table, the front, or each item of a meal deal.
2. Tap **Read the label**. The reader handles values per 100 g, per serving or per pack.
3. Check the result against the photo before you save. The AI can misread a digit.
4. Missing and estimated values are marked, for example "Not found: fibre. They stay unknown,
   not zero."
5. If the AI cannot read pictures, or is not set up, nothing is read. Type the values in and
   the photo is still attached to the food.

### Favourites and archiving

- Tap the **star** to favourite a food.
- Use **Duplicate** to copy a food and change a value or two.
- Use **Archive** to hide a food you no longer buy. It stays in your diary. Use **Restore
  from archive** to bring it back.

## 4. Logging food fast

### Quick add

1. Tap **Quick add** on Today. Choose the **Meal**.
2. Search your foods, or use the lists: **Favourites**, **Recent**, **Frequent**, **Recipes**,
   **Templates** and **Prepared**.
3. Tap a food, set the amount and unit (g, ml, kg, l, serving or package), then tap **Log**.
4. You can pick several foods first. The button shows the total calories.

A saved shake can be logged in three taps: open Quick add, tap the shake, tap **Log**.

### Quick calories

For food with no details, tap **Quick calories**. Enter the calories, and protein, carbs and
fat if you know them. The name is optional. Anything left empty stays unknown.

### Fractions and several servings

Log part of a serving (such as 0.5 serving) or several (such as 2 wraps). The entry shows
the portion it was logged as.

### Copying a meal or a day

- Open a meal's menu on Today and choose **Copy {meal} from another day** or **Copy {meal}
  from**.
- Use **Day actions** for the whole day: **Copy yesterday here**, **Copy the day before
  here**, **Repeat a day**, or **Repeat another day here**.
- Each copy shows a message with **Undo**.

### Templates

Open a meal's menu and choose **Save as a template**, give it a name, and tap **Save**. Log it
again from **Templates** in Quick add.

### Editing and deleting

1. Tap a diary entry. You can change the **Meal**, the **Day** or the quantity. Tap **Save**.
2. Tap **Delete this item** to remove it. If it was logged with other items, tap **Delete all
   N logged together** to remove them all.
3. Right after logging or copying, the message at the bottom has an **Undo** button.

Quick calorie entries and estimates have no food behind them, so their amount cannot be
changed. Move them or delete and add them again.

### Logging a past day

Use **Previous day** and **Next day** on Today to pick the day, then log as normal. Quick add
logs to the day shown at the top. Tap **Today** to come back.

### Your entries keep their values

Each entry stores the food's values as they were when you logged it. Editing or deleting a
food later does not change your history. Changing an entry's amount works out the new totals
from that entry's own values.

## 5. The food assistant

Open it from the sparkles icon. It needs the AI. Without it, the screen says the AI is not set
up, and everything else still works.

### Describing a meal

1. Type what you ate, for example "150 g of chicken breast, 100 g of pasta and 30 g of
   cheddar", or "log the same lunch I had yesterday".
2. Choose the **Day** and **Meal**, then tap **Work it out**.
3. Check the confirm list. Nothing is saved until you confirm it.

Each item has one of four statuses:

- **Matched:** found in your foods. Tick it to include it.
- **Choose one:** more than one food fits. Pick the right one, or **Search my foods**.
- **Not found:** not in your foods. Tap **Create this food**.
- **Needs an amount:** add the weight or quantity first.

Tap **Log** (for example, **Log 3 items**) to save what you have ticked.

For "the same lunch as yesterday", you are asked **Copy {meal} from {day}?**, with **Copy it**.

### Instant logging

Off by default. Turn it on in Food settings under AI. When it is on, a description made only
of foods you have verified, with nothing unclear, is logged straight away with an Undo.

### Meal photos

A photo of a meal gives rough estimates only. Each item is marked as an estimate. Correct any
weight you know, then tap **Log N estimated items**.

### Creating a recipe from a description

Choose **Create a recipe from a description** in the assistant, describe the ingredients with
amounts and how many it makes, and tap **Draft the recipe**. You get a draft to check. Nothing
is saved until you save the recipe.

## 6. Recipes and batch cooking

### Making a recipe

1. Go to **Recipes** and tap **New**. Enter the name, servings and method.
2. Under **Ingredients**, tap **Add food** and pick each food from your saved foods, so the
   numbers are real values.
3. Set the quantity and unit for each. Choose **Raw** or **Cooked** to say how it was weighed.
4. Add a **substitute** if you have a swap for an ingredient.
5. The **Nutrition** panel shows per serving, the whole recipe and per 100 g cooked. A plus
   sign means some ingredient has no value saved, so the real figure is higher.
6. Tap **Save**.

### Importing from text

Tap **Import from text** and paste the ingredients (one per line) and the method. Web
addresses are not opened, so copy the text from the page first. Tap **Read recipe**. Lines
that do not match a saved food are listed under **Not matched yet**, where you can **Find
food** or **Skip** them.

### Preparing a batch

Weigh the finished batch and save that weight on the recipe first, so you can log by weight.
**View for servings** scales the view only. The recipe still makes its saved servings.

1. Open the recipe and tap **Prepare a batch**.
2. Enter the **Servings in the batch**, the **Weight of the finished batch (g)**, where it is
   **Keep it in**, and its **Eat by** date.
3. Tick **Take the ingredients out of the pantry** if you want them taken off your stock.
4. Tap **Prepare batch**.

The raw ingredients come out of the pantry once, here. The batch then sits in your pantry as
portions. If stock was short, the batch is still made and you are told about the shortfall.

### Logging a portion

Open the batch under **Cooked batches** in the pantry (or the recipe) and tap **Log a
portion**. Enter the **Portions eaten**, or grams if you saved a cooked weight, then tap **Log
it**. Only the portion count goes down. The raw ingredients are not taken out again.

A recipe you have logged or planned cannot be deleted, so archive it instead.

## 7. Pantry

The pantry is what you have at home. It drives the alerts, **What can I make?**, shopping
lists and, if you choose, stock taken off when you log.

### Adding things

1. After a shop, tap **I bought these**. Add what you got.
2. Choose where it goes: **Fridge**, **Freezer**, **Cupboard**, **Supplements** or **Other**.
3. Enter an amount, or tap **Just have it** to note you have it without counting.
4. Add a **Use by** date if there is one, then tap **Add to the pantry**.

To add a single food, tap **Add one food**.

### Amounts, states and batches

- **Exact amounts** can be taken off by amount when you log.
- **In stock, running low or out:** use **How it is doing** for foods you do not weigh. These
  are never taken off by amount.

You can keep several rows for one food, each with its own use-by date. On a row you can use
**Used some**, **Save the amount**, **Mark opened**, **Move to**, or **Throw away**, which
records that you threw it away. **Remove** deletes the row without recording anything.

### Alerts

The page groups items under **Expired**, **Use soon**, **Running low** and **Needs
attention**. For a warning when stock drops, enter an amount under **Tell me when it drops
to**. Leave it empty for no alert.

### What can I make?

Tap **Show me**. It lists recipes whose ingredients are all in stock. It is a rough check.

## 8. What should I eat?

Tap **What should I eat?** on Today. It suggests meals from your recipes, cooked batches and
foods.

- **Left today** shows what is left of your targets. Without targets it says "no targets set".
- **Filters:** **Ready now**, **Under 20 min**, **High protein**, **Batch cook**, **Portable,
  for work**.
- **Leave out** removes foods you do not want, such as "onion".
- **Describe what you want** and **Ask the assistant** let you describe a meal (needs the AI).

Results are grouped as **Already cooked**, **You can make now** and **Needs a few things**.
The ranking looks at how a meal fits what is left today, whether you have the ingredients,
whether anything in it is about to expire, and your filters and preferences. Each suggestion
shows its reasons.

From a suggestion you can **Log a portion** or **Log a serving**, **Plan it**, **Add missing
to shopping list**, or **Open recipe**.

AI ideas have no calorie or protein numbers until you make one into a recipe.

## 9. Meal plan and shopping

### Planning a week

Planning never logs food.

1. Open **Plan**. Move between weeks with **Previous week**, **This week** and **Next week**.
2. Choose a day and meal and plan a **Recipe**, a **Food**, a cooked **Batch**, or
   **Leftovers** (a note such as "Leftover chicken pasta", with no numbers).
3. Each day shows its planned totals and how far they are towards the target.

When you eat a planned meal, tap **Log**, or **Log this now** from the menu. That writes it to
your diary. **Move to another day or meal** moves it. **Remove from the plan** does not touch
your diary.

### Copying last week, or generating with AI

- **Copy last week** adds last week's meals to this week, beside what is already planned.
- **Generate with AI** (needs the AI) asks for the dates and anything to bear in mind, such as
  "batch cook on Sunday". Tap **Suggest a week**, untick what you do not want, then add the
  rest. **Discard** drops the suggestions. Nothing is logged.

### Making a shopping list

1. In **Shopping**, under **From the meal plan**, pick **From** and **To** dates, then tap
   **Make a list**. **Shopping list for this week** on the Plan page does the same.
2. The list is what the plan needs, less what is already in your pantry. Stock that will
   expire before the plan starts does not count.
3. Quantities are rounded up to whole packs where the pack size is known.
4. Items marked **Maybe have** are stock recorded only as in stock, with no amount. They are
   not ticked, so check the cupboard first.
5. Anything that could not be worked out is listed under **Some things could not be worked
   out**.

### Using the list in the shop

- Tap an item to tick it. It moves to **In the trolley**. **Untick everything** resets it.
- Sort **By shop** or **By aisle**. The total shows what is still to buy.
- Tap **Add ticked items to the pantry**, then **Put them in**. They go in as "have it".

For a weekly shop, tick **Reusable (keep it and untick it each week)** when you create the
list. **Buy often** lists items you add often.

## 10. Insights

Pick **7 days**, **30 days** or **90 days**.

- **Averages count logged days only.** The header says how many days you logged, so a week
  with four logged days averages those four.
- **Calories and protein each day** show a target line if you have set targets. A day within
  10% of the protein target counts as reached.
- **Training days and rest days** compare your eating on each kind of day.
- **Planned and eaten** compares your plan with your log, on days you have both.
- **Weight** shows a trend from openGym weigh-ins. It needs at least two in the period.
- **Week by week** puts training sessions beside that week's eating.

These are patterns to look at, not proof of anything.

## 11. Your data

Find these in **Food settings**, under **Your data**. They are copies you keep.

- **Export everything (JSON)** downloads all your food data in an open format.
- **Export as CSV** downloads a spreadsheet for each of diary, foods, recipes and pantry.
- **Download a SQLite backup** downloads a complete copy of your food database file.
- **Import a JSON backup** loads a file you exported from Food settings. Choose one of two
  modes:
  - **Merge into my food data** adds what is in the file and keeps what you have.
  - **Replace everything** removes all your foods, diary, recipes and pantry, then loads the
    file. The app asks **Replace all food data?** first. It cannot be undone, so download a
    backup before you replace.

### Keeping it safe

Exports and backups contain your food diary, so store them as carefully as the `./data`
folder. On a Raspberry Pi, copying the whole `./data` folder is a full backup, Food included.
