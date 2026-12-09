import { connectorUrl, hashToken, newToken } from '../auth.js'
import type { Sex } from '../domain/types.js'
import type { Store } from '../store/index.js'

export async function createFamily(
  store: Store,
  baseUrl: string,
  input: { babyName: string; birthDate: string; sex: Sex | null; relation: string; timezone?: string; feedIntervalMin?: number | null },
) {
  const family = await store.createFamily({ name: `${input.babyName}네`, timezone: input.timezone ?? 'Asia/Seoul' })
  const member = await store.addMember(family.id, input.relation, 'owner')
  const baby = await store.addBaby({
    familyId: family.id,
    name: input.babyName,
    birthDate: input.birthDate,
    sex: input.sex,
    feedIntervalMin: input.feedIntervalMin ?? null,
  })
  const token = newToken()
  await store.saveToken(member.id, hashToken(token))
  return { family, member, baby, token, url: connectorUrl(baseUrl, token) }
}

/** 메모리 저장소로 띄울 때 쓰는 체험용 가족 */
export async function seedDemoFamily(store: Store, baseUrl: string) {
  const birth = new Date(Date.now() - 23 * 86400000).toISOString().slice(0, 10)
  return createFamily(store, baseUrl, { babyName: '하린', birthDate: birth, sex: 'girl', relation: '엄마', feedIntervalMin: 180 })
}
