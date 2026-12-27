import { fetchVehicleByPlate } from '@/lib/utils/plateApi'
import { vehicleLabel } from '@/lib/yard/front'

/** "make model year" from the Ministry of Transport registries; null if unknown or slow to answer. */
export async function frontVehicle(plate: string): Promise<string | null> {
  const v = await Promise.race([
    fetchVehicleByPlate(plate),
    new Promise<null>(r => setTimeout(() => r(null), 5000)),
  ])
  return vehicleLabel(v)
}
