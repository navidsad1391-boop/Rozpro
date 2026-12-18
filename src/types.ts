export type Role = 'admin' | 'manager' | 'staff';
export type User = {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  active: boolean;
};
export type Row = Record<string, any>;
export type Preferences = {
  theme: 'light' | 'dark';
  background: string;
  widgets: string[];
};
