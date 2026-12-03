// Stand-in for the school's directory API. The real one would return the same
// shapes; swap these functions for HTTP calls when it exists.
//
// Users: { id, role }. A user row is created in the DB on first login (with the
// password typed then), as before.
// Classes: weekly slots, each naming its course, teacher and enrolled students.
// They are synced into `timetable` / `timetable_user` at every backend start
// (see syncMockClasses), keyed by `key`.

const users = [
  { id: 'user1', role: 'student' },
  { id: 'user2', role: 'student' },
  { id: 'user3', role: 'student' },
  { id: 'user4', role: 'student' },
  // No classes at all: borrowing always needs an approved request.
  { id: 'user5', role: 'student' },
  // teacher1 teaches the demo slot created by `npm run seed:demo`.
  { id: 'teacher1', role: 'teacher' },
  // teacher2 and teacher3 have no class during the demo window.
  { id: 'teacher2', role: 'teacher' },
  { id: 'teacher3', role: 'teacher' },
];

// day_of_week: 0 = Sunday … 6 = Saturday; times are lab-local (LAB_TIMEZONE).
const classes = [
  {
    key: 'mock-embedded-mon-0900',
    course: 'Embedded Systems',
    day_of_week: 1, start_time: '09:00', end_time: '10:30',
    teacher_id: 'teacher1',
    student_ids: ['user1', 'user2', 'user3'],
  },
  {
    key: 'mock-embedded-wed-1400',
    course: 'Embedded Systems',
    day_of_week: 3, start_time: '14:00', end_time: '15:30',
    teacher_id: 'teacher1',
    student_ids: ['user1', 'user2', 'user3', 'user4'],
  },
  {
    key: 'mock-iot-tue-0800',
    course: 'IoT Lab',
    day_of_week: 2, start_time: '08:00', end_time: '09:30',
    teacher_id: 'teacher2',
    student_ids: ['user2', 'user4'],
  },
];

export const getMockUsers = async () => users.map((user) => ({ ...user }));

export const getMockUser = async (id) => {
  const user = users.find((u) => u.id === id);
  return user ? { ...user } : undefined;
};

export const getMockClasses = async () =>
  classes.map((c) => ({ ...c, student_ids: [...c.student_ids] }));

export const getMockTeachers = async () => users.filter((u) => u.role === 'teacher').map((u) => ({ ...u }));
