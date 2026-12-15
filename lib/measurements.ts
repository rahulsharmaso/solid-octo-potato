import type { Garment } from './spec/schema'

/** Body measurements shown in the size chart editor, per garment (mm). */
export const MEASUREMENT_LABELS: Record<string, string> = {
  chest: 'Chest',
  waist: 'Waist',
  hips: 'Hips',
  seat: 'Seat',
  neck: 'Neck',
  shoulderToShoulder: 'Shoulder width',
  hpsToWaistBack: 'Back length (neck to waist)',
  waistToHips: 'Waist to hips',
  shoulderToWrist: 'Arm length',
  biceps: 'Upper arm',
  wrist: 'Wrist',
  head: 'Head',
  waistToFloor: 'Waist to floor',
  waistToKnee: 'Waist to knee',
  waistToSeat: 'Waist to seat',
  knee: 'Knee',
  crossSeam: 'Crotch length (front to back)',
}

export const MEASUREMENTS_FOR: Record<Garment, string[]> = {
  hoodie: ['chest', 'hips', 'neck', 'shoulderToShoulder', 'hpsToWaistBack', 'waistToHips', 'shoulderToWrist', 'biceps', 'wrist', 'head'],
  tshirt: ['chest', 'waist', 'hips', 'neck', 'shoulderToShoulder', 'hpsToWaistBack', 'waistToHips', 'shoulderToWrist', 'biceps'],
  shirt: ['chest', 'waist', 'hips', 'neck', 'shoulderToShoulder', 'hpsToWaistBack', 'waistToHips', 'shoulderToWrist', 'biceps', 'wrist'],
  trousers: ['waist', 'seat', 'waistToSeat', 'waistToKnee', 'waistToFloor', 'knee', 'crossSeam'],
}
