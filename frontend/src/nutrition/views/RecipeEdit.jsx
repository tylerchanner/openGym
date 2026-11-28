// Placeholder: replaced by the screen itself.
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import { nt } from '../i18n.js'

export default function RecipeEdit() {
  return <div className="narrow">
    <FoodHeader title={nt('Recipe')} />
    <SectionNav />
  </div>
}
