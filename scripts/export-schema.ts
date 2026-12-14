import { writeFileSync } from 'node:fs'
import { z } from 'zod'
import { GarmentSpecSchema } from '../lib/spec/schema'

const json = z.toJSONSchema(GarmentSpecSchema)
writeFileSync('schema/garment-spec.schema.json', JSON.stringify(json, null, 2) + '\n')
console.log('wrote schema/garment-spec.schema.json')
