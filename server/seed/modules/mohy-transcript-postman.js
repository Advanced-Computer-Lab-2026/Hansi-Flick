import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { connectDB, disconnectDB } from '../../config/db.js'
import env from '../../config/env.js'
import { ROLES } from '../../constants/index.js'
import { User } from '../../models/index.js'

// Optional: signs the expired, inactive and deleted session tokens that the 55 and 56
// collections use for their extra session checks. Collections discover IDs themselves.
try {
  if (!env.isDevelopment) throw new Error('Postman preparation only runs in development')
  await connectDB()
  const find = (email) => User.findOne({ email }).lean()
  const [populated, empty, inactive, normal, long] = await Promise.all([
    find('req55.full@student.guc.edu.eg'),
    find('req55.empty@student.guc.edu.eg'),
    find('req55.inactive@student.guc.edu.eg'),
    User.findOne({ role: ROLES.NORMAL_STUDENT }).lean(),
    find('req56.long@student.guc.edu.eg'),
  ])
  if (!populated || !empty || !inactive || !normal || !long)
    throw new Error('Run npm run seed, or node server/seed/modules/mohy.js --transcripts, first')
  const sign = (id, expiresIn) => jwt.sign({ sub: String(id) }, env.jwtSecret, { expiresIn })
  const values = {
    baseUrl: process.argv[2] || 'http://localhost:5001/api',
    populatedStudentId: String(populated._id),
    emptyStudentId: String(empty._id),
    normalStudentId: String(normal._id),
    longStudentId: String(long._id),
    expiredToken: sign(populated._id, -1),
    inactiveToken: sign(inactive._id, 600),
    deletedToken: sign(new mongoose.Types.ObjectId(), 600),
  }
  const output = path.join(os.tmpdir(), 'mohy-req55.postman_environment.json')
  await writeFile(
    output,
    JSON.stringify(
      {
        name: 'Req 55 local fixtures',
        _postman_variable_scope: 'environment',
        _postman_exported_at: new Date().toISOString(),
        _postman_exported_using: 'Mohy transcript test setup',
        values: Object.entries(values).map(([key, value]) => ({
          key,
          value,
          enabled: true,
          type: key.endsWith('Token') ? 'secret' : 'default',
        })),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  )
  console.log(`Postman environment written to ${output}; session fixtures expire in 10 minutes.`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await disconnectDB()
}
