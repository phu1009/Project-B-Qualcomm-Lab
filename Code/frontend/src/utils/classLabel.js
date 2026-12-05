// How a class session is named everywhere in the admin web. One course can run
// in several sessions (e.g. Embedded Systems on Wednesday and on Friday), so a
// session is always shown with its day, time, teacher and class id.
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const hhmm = (time) => String(time ?? '').slice(0, 5)

// "Friday 14:00–16:00"
export const sessionText = (cls) => `${DAYS[cls.day_of_week]} ${hhmm(cls.start_time)}–${hhmm(cls.end_time)}`

// "Embedded Systems · Friday 14:00–16:00 · JimmyLe · #121"
export const classLabel = (cls) =>
  [cls.course_name, sessionText(cls), cls.teacher_id || 'no teacher', `#${cls.id}`].join(' · ')

// Two sessions on the same day whose times overlap.
export const overlaps = (a, b) =>
  a.id !== b.id && a.day_of_week === b.day_of_week && a.start_time < b.end_time && b.start_time < a.end_time
