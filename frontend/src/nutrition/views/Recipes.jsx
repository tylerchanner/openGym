// Placeholder: replaced by the screen itself.
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import { nt } from '../i18n.js'

export default function Recipes() {
  return <div className="narrow">
    <FoodHeader title={nt('Recipes')} />
    <SectionNav />
  </div>
}
