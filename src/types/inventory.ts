export type StockStatus = 'OK' | 'PEDIR' | 'SEM CONTAGEM';

export type UserRole = 'manager' | 'operator' | 'pending';

export const BLUEPRINT_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_\-]+$/,
  MAX_ID_LEN: 128,
  MAX_DISPLAY_NAME: 100,
  MAX_EMAIL: 150,
  MAX_PHOTO_URL: 500,
  MAX_PRODUCT_NAME: 120,
  MAX_UNIT_MEASURE: 20,
  MAX_MIN_STOCK: 100000,
  MAX_SORT_ORDER: 1000,
  MAX_UNIT_NAME: 80,
  MAX_UNIT_CODE: 20,
  MAX_CURRENT_COUNT: 1000000,
  MAX_SUMMARY_LEN: 240,
  MAX_SUPPLIER_NAME: 80,
  MAX_SUPPLIER_WHATSAPP: 30,
  MAX_SUPPLIER_NOTES: 300,
  MAX_NOTES_LEN: 500,
  MAX_ORDER_ITEMS: 100,
} as const;

export const BOOTSTRAP_ADMIN_EMAIL = 'julianamteixeira01@gmail.com';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  role: UserRole;
  assignedUnitId: string;
  assignedUnitName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Supplier {
  id: string;
  name: string;
  whatsapp: string;
  notes: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Product {
  id: string;
  name: string;
  unitMeasure: string;
  minStock: number;
  sortOrder: number;
  active: boolean;
  supplierId: string;
  supplierName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Unit {
  id: string;
  name: string;
  code: string;
  active: boolean;
  operatorUid?: string;
  operatorEmail?: string;
  countedItems: number;
  totalItems: number;
  itemsToOrder: number;
  lastCountByName: string;
  lastCountByUid: string;
  lastCountAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface UnitDirectoryItem {
  id: string;
  unitId: string;
  name: string;
  code: string;
  active: boolean;
  claimed: boolean;
  updatedAt: Date;
}

export interface UnitInvite {
  id: string;
  unitId: string;
  unitName: string;
  email: string;
  createdByUid: string;
  createdAt: Date;
}

export interface UnitMember {
  id: string;
  uid: string;
  displayName: string;
  email?: string;
  unitId: string;
  inviteId: string;
  joinedAt: Date;
}

export interface StockEntry {
  id: string;
  unitId: string;
  productId: string;
  productName: string;
  unitMeasure: string;
  minStock: number;
  currentCount: number;
  hasCount: boolean;
  status: StockStatus;
  qtyToOrder: number;
  updatedByUid: string;
  updatedByName: string;
  updatedAt: Date;
}

export interface ActivityLog {
  id: string;
  unitId: string;
  unitName: string;
  actorUid: string;
  actorName: string;
  countedItems: number;
  totalItems: number;
  itemsToOrder: number;
  summary: string;
  createdAt: Date;
}

export interface ConsolidatedOrderItemRecord {
  productId: string;
  productName: string;
  unitMeasure: string;
  totalQty: number;
  breakdownText: string;
}

export interface ConsolidatedOrder {
  id: string;
  supplierName: string;
  status: 'sent' | 'draft';
  notes: string;
  totalUnits: number;
  totalProducts: number;
  totalQuantity: number;
  items: ConsolidatedOrderItemRecord[];
  createdByUid: string;
  createdByName: string;
  createdAt: Date;
}

export interface UnitMinStock {
  id: string;
  unitId: string;
  productId: string;
  minStock: number;
  updatedByUid: string;
  updatedAt: Date;
}

export interface ManagerInvite {
  id: string;
  email: string;
  createdByUid: string;
  createdAt: Date;
}

export interface OrderCycle {
  id: string;
  cycleNumber: number;
  startedAt: Date;
  updatedByUid: string;
  updatedByName: string;
}
