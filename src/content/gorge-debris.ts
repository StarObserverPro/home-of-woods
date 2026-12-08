/** Visible deposited stones; the supporting landform owns their height and location. */
export const GORGE_DEBRIS={
  seed:0x5839ba1d,limit:540,attempts:4700,barAttempts:300,
  minZ:-42,maxZ:89,nearBound:87,
  band:[3.8,12.8],minimumDeposit:.18,maximumSlope:1.15,
  small:[.18,.43],medium:[.44,.92],large:[.95,1.7],
  walkableFootprintStep:.35,maximumWalkableProtrusion:.075,
} as const;
