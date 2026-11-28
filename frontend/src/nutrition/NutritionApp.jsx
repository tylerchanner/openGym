// The Food area: one route in App.jsx (/food/*) and everything under it lives in this folder.
// The sections are chips under the title rather than more tabs: the tab bar already holds
// openGym's own five, and the diary (Today) is where nearly every visit starts and ends.
import { Suspense, lazy } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { nt } from './i18n.js'
import { nutritionReachable } from './api.js'
import './nutrition.css'

const Today = lazy(() => import('./views/Today.jsx'))
const Foods = lazy(() => import('./views/Foods.jsx'))
const FoodEdit = lazy(() => import('./views/FoodEdit.jsx'))
const Recipes = lazy(() => import('./views/Recipes.jsx'))
const RecipeEdit = lazy(() => import('./views/RecipeEdit.jsx'))
const Pantry = lazy(() => import('./views/Pantry.jsx'))
const MealPlan = lazy(() => import('./views/MealPlan.jsx'))
const Shopping = lazy(() => import('./views/Shopping.jsx'))
const ShoppingList = lazy(() => import('./views/ShoppingList.jsx'))
const Insights = lazy(() => import('./views/Insights.jsx'))
const Assistant = lazy(() => import('./views/Assistant.jsx'))
const NutritionSettings = lazy(() => import('./views/NutritionSettings.jsx'))

export default function NutritionApp() {
  if (!nutritionReachable()) return <div className="narrow">
    <div className="hdr"><div><h1>{nt('Food')}</h1></div></div>
    <div className="muted" style={{ padding: '24px 4px', lineHeight: 1.5 }}>
      {nt('The food diary is kept on your openGym server. Pair this phone with your server to use it.')}
    </div>
  </div>
  return <Suspense fallback={<div className="nu-loading" aria-busy="true" />}>
    <Routes>
      <Route index element={<Today />} />
      <Route path="foods" element={<Foods />} />
      <Route path="foods/:id" element={<FoodEdit />} />
      <Route path="recipes" element={<Recipes />} />
      <Route path="recipes/:id" element={<RecipeEdit />} />
      <Route path="pantry" element={<Pantry />} />
      <Route path="plan" element={<MealPlan />} />
      <Route path="shopping" element={<Shopping />} />
      <Route path="shopping/:id" element={<ShoppingList />} />
      <Route path="insights" element={<Insights />} />
      <Route path="assistant" element={<Assistant />} />
      <Route path="settings" element={<NutritionSettings />} />
      <Route path="*" element={<Navigate to="/food" replace />} />
    </Routes>
  </Suspense>
}
