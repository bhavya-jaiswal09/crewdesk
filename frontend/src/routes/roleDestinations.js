export const ADMIN_PATHS = {
  overview: '/admin/overview',
  teams: '/admin/teams',
  employees: '/admin/employees',
  tasks: '/admin/tasks',
  messages: '/admin/messages',
}

export const EMPLOYEE_PATHS = {
  overview: '/employee/overview',
  tasks: '/employee/tasks',
  messages: '/employee/messages',
}

export const ROLE_DESTINATIONS = {
  owner: '/owner/overview',
  admin: ADMIN_PATHS.overview,
  employee: EMPLOYEE_PATHS.overview,
}

export const OWNER_ORGANIZATIONS_PATH = '/owner/organizations'
export const OWNER_ADMINISTRATORS_PATH = '/owner/administrators'
export const OWNER_ORGANIZATION_DETAILS_PATH = `${OWNER_ORGANIZATIONS_PATH}/:organizationId`
