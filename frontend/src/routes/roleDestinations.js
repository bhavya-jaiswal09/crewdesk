export const ADMIN_PATHS = {
  overview: '/admin/overview',
  teams: '/admin/teams',
  employees: '/admin/employees',
  tasks: '/admin/tasks',
}

export const ROLE_DESTINATIONS = {
  owner: '/owner/overview',
  admin: ADMIN_PATHS.overview,
  employee: '/employee/tasks',
}

export const OWNER_ORGANIZATIONS_PATH = '/owner/organizations'
export const OWNER_ORGANIZATION_DETAILS_PATH = `${OWNER_ORGANIZATIONS_PATH}/:organizationId`
