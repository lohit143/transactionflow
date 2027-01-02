export type Role = 'member' | 'viewer' | 'admin'
export const roleNames: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' }
export const roleHelp: Record<Role, string> = {
  member: 'Can add entries and edit their own.',
  viewer: 'Can view shared data only.',
  admin: 'Can edit all entries and manage members.',
}
