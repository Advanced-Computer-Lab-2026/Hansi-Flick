import mongoose from 'mongoose'
import { connectDB, disconnectDB } from '../config/db.js'
import env from '../config/env.js'
import * as models from '../models/index.js'
import { SEED_PASSWORD, seedBase } from './base.js'
import seedAbdelrahman from './modules/abdelrahman.js'
import seedAdham from './modules/adham.js'
import seedArwa from './modules/arwa.js'
import seedGalaby from './modules/galaby.js'
import seedGoda from './modules/goda.js'
import seedHamo from './modules/7amo.js'
import seedLayal from './modules/layal.js'
import seedMohy from './modules/mohy.js'
import seedNour from './modules/nour.js'

// `npm run seed` wipes the database named in MONGO_DB and refills it:
// seed/base.js first, then every teammate's module in this fixed order
// (modules others build on come first).
const MODULES = [
  ['arwa', seedArwa],
  ['nour', seedNour],
  ['abdelrahman', seedAbdelrahman],
  ['adham', seedAdham],
  ['galaby', seedGalaby],
  ['7amo', seedHamo],
  ['layal', seedLayal],
  ['mohy', seedMohy],
  ['goda', seedGoda],
]

const EVAL_DB = 'acl_eval'

function checkTarget() {
  const isEvalRun = process.argv.includes('--eval')
  if (!env.mongoDb.startsWith('acl_')) {
    return `MONGO_DB is "${env.mongoDb}". Set it to your own database, acl_<yourname>.`
  }
  if (env.mongoDb === EVAL_DB && !isEvalRun) {
    return `MONGO_DB is ${EVAL_DB}, the evaluation database. Only Goda seeds it, with npm run seed:eval.`
  }
  if (isEvalRun && env.mongoDb !== EVAL_DB) {
    return `npm run seed:eval only seeds ${EVAL_DB}, but MONGO_DB is ${env.mongoDb}.`
  }
  return null
}

// Slot.assignedCount must match the schedules that use each slot (req 22).
async function recountSlotSeats() {
  const counts = await models.StudentSchedule.aggregate([
    { $unwind: '$entries' },
    { $unwind: '$entries.slots' },
    { $group: { _id: '$entries.slots', count: { $sum: 1 } } },
  ])
  await models.Slot.updateMany({}, { assignedCount: 0 })
  if (counts.length) {
    await models.Slot.bulkWrite(
      counts.map(({ _id, count }) => ({
        updateOne: { filter: { _id }, update: { assignedCount: count } },
      })),
    )
  }
}

async function clearDatabase() {
  // Wait for startup index builds, then drop every collection and rebuild indexes.
  await Promise.all(Object.values(models).map((model) => model.init()))
  const { db } = mongoose.connection
  const collections = await db.listCollections().toArray()
  await Promise.all(
    collections
      .filter(({ name }) => !name.startsWith('system.'))
      .map(({ name }) => db.dropCollection(name)),
  )
  await Promise.all(Object.values(models).map((model) => model.createIndexes()))
}

async function printSummary(base) {
  console.log('\nCollections:')
  for (const [name, model] of Object.entries(models)) {
    console.log(`  ${name.padEnd(18)} ${await model.countDocuments()}`)
  }
  const { administrator, coordinator, advisors, advisingStudents, normalStudents } = base.users
  console.log(`\nEvery user's password: ${SEED_PASSWORD}`)
  console.log(`  Administrator     ${administrator.email}`)
  console.log(`  Coordinator       ${coordinator.email}`)
  console.log(`  Advisor           ${advisors[0].email}`)
  console.log(`  Advising student  ${advisingStudents[0].email}`)
  console.log(`  Normal student    ${normalStudents[0].email}`)
}

const problem = checkTarget()
if (problem) {
  console.error(problem)
  process.exit(1)
}

try {
  await connectDB()
  console.log(`Clearing ${env.mongoDb}...`)
  await clearDatabase()

  console.log('Seeding base data...')
  const base = await seedBase()
  for (const [name, seedModule] of MODULES) {
    console.log(`Seeding module: ${name}`)
    await seedModule(base)
  }
  await recountSlotSeats()

  await printSummary(base)
  console.log('\nSeed complete.')
} catch (error) {
  console.error('\nSeed failed:', error)
  process.exitCode = 1
} finally {
  await disconnectDB()
}
