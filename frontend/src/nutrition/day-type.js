// Training day or rest day, from openGym's own data: a workout logged that day, else a routine
// with exercises planned for it (Plan's week, day overrides included). Nutrition targets can
// differ between the two (Food settings, "Different targets on training days").
import { effectiveRoutines } from '../lib/history.js'

export function dayTypeOf(S, iso) {
  if ((S?.workouts || []).some(w => typeof w?.d === 'string' && w.d.slice(0, 10) === iso)) return 'training'
  try { return effectiveRoutines(S, iso).some(r => r.ex?.length) ? 'training' : 'rest' } catch { return 'rest' }
}
