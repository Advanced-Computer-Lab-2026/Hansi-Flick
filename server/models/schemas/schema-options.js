// Options every model uses: createdAt/updatedAt, virtuals in API output, no __v or
// duplicate `id` field. Pass `toJSON` to extend the output transform (see User).
export function schemaOptions({ toJSON = {} } = {}) {
  return {
    timestamps: true,
    id: false,
    toJSON: { virtuals: true, versionKey: false, ...toJSON },
    toObject: { virtuals: true, versionKey: false },
  }
}
