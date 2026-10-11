import { COURSE_TYPES, MAJORS } from '../../constants/index.js'

// Every course from the "MET and DMET Curriculum" sheet. Hours are
// [lecture, tutorial, lab]; credit hours are their total (the sheet's "Total Hours").
//
// Sheet quirks resolved here:
// - DMET 502 is DMET semester 5 and CSEN semester 7; the sheet's semester-5 row shows
//   0 total hours by mistake, so the semester-7 row (6 hours) is used.
// - "CSEN  703" and "DMET603" are normalized by the Course model.
// - Seminar has no code in the sheet ("CSEN/DMET xxxx"), so it is SEM 1001.
// - English and German courses are "usually semesters 1-4"; they're spread one per
//   semester. German, Seminar, Introduction to Management and Project Management
//   are humanities (req 60).
// - The sheet gives English and German hours without a lecture/tutorial/lab split.
//   Per the team: every English course is 1 weekly tutorial (2 tutorial hours) and
//   every German course 2 weekly tutorials (4 tutorial hours).
// - Lecture/tutorial/lab hours are that component's credit hours. Each meeting is a
//   90-minute slot; per the product manager the hours suggest roughly one meeting
//   per 2 hours (3 lecture hours -> 2 lectures, suggestedMeetingCount), and the
//   instructor decides which meetings are weekly or every other week.

const { CSEN, DMET } = MAJORS
const both = (semester) => [
  { major: CSEN, semester },
  { major: DMET, semester },
]
const csen = (semester) => [{ major: CSEN, semester }]
const dmet = (semester) => [{ major: DMET, semester }]

const course = (
  code,
  name,
  [lectureHours, tutorialHours, labHours],
  curriculum,
  prerequisites = [],
  courseType = COURSE_TYPES.CORE,
) => ({
  code,
  name,
  lectureHours,
  tutorialHours,
  labHours,
  creditHours: lectureHours + tutorialHours + labHours,
  curriculum,
  prerequisites,
  courseType,
})

const HUMA = COURSE_TYPES.HUMA

export const CURRICULUM = [
  // Semester 1
  course('CSEN 102', 'Introduction to Computer Science', [2, 2, 2], both(1)),
  course('MATH 103', 'Maths', [4, 4, 0], both(1)),
  course('CHEMp 102', 'Chemistry (practical)', [0, 0, 2], both(1)),
  course('CHEMt 102', 'Chemistry (theory)', [2, 2, 0], both(1)),
  course('PHYS 101', 'Physics', [3, 2, 0], both(1)),
  course('EDPT 201', 'Production Technology', [1, 2, 0], both(1)),
  course('AS 102', 'English for Academic Purposes', [0, 2, 0], both(1)),
  course('DE 101', 'German 1', [0, 4, 0], both(1), [], HUMA),

  // Semester 2
  course('MATH 203', 'Mathematics I', [4, 4, 0], both(2), ['MATH 103']),
  course('PHYS 202', 'Physics II', [3, 2, 0], both(2), ['PHYS 101']),
  course('CSEN 202', 'Introduction to Computer Programming', [2, 2, 2], both(2), ['CSEN 102']),
  course('ENGD 301', 'Engineering Drawing and Design', [1, 2, 0], both(2)),
  course('ELCT 201', 'Digital Logic Design', [2, 2, 0], both(2)),
  course('SM 101', 'Scientific Methods', [0, 2, 0], both(2)),
  course('DE 202', 'German 2', [0, 4, 0], both(2), ['DE 101'], HUMA),

  // Semester 3
  course('MATH 301', 'Mathematics III', [4, 4, 0], both(3), ['MATH 103', 'MATH 203']),
  course('PHYSp 301', 'Physics III (practical)', [0, 0, 2], both(3)),
  course('PHYSt 301', 'Physics III (theory)', [3, 2, 0], both(3), ['PHYS 101', 'PHYS 202']),
  course('ELCT 301', 'Electric Circuits I', [2, 2, 2], both(3)),
  course('CSEN 301', 'Data Structures and Algorithms', [2, 2, 2], both(3), [
    'CSEN 102',
    'CSEN 202',
  ]),
  course('RPW 401', 'Research Paper Writing', [0, 2, 0], both(3)),
  course('DE 303', 'German 3', [0, 4, 0], both(3), ['DE 202'], HUMA),

  // Semester 4
  course('MATH 401', 'Mathematics IV Probability and Statistics', [2, 2, 0], both(4), [
    'MATH 103',
    'MATH 203',
    'MATH 301',
  ]),
  course('CSEN 403', 'Concepts of Programming Languages', [2, 2, 0], both(4), ['CSEN 202']),
  course('CSIS 402', 'Computer Organization and System Programming', [2, 2, 0], both(4), [
    'ELCT 201',
  ]),
  course('CSEN 401', 'Computer Programming Lab', [2, 0, 2], both(4), ['CSEN 202', 'CSEN 301']),
  course('ELCT 401', 'Electric Circuits II', [2, 2, 2], both(4), ['ELCT 301']),
  course('COMM 401', 'Signal and System Theory', [2, 2, 2], both(4), ['MATH 103']),
  course('CPS 402', 'Communication and Presentation Skills', [0, 2, 0], both(4)),
  course('DE 404', 'German 4', [0, 4, 0], both(4), ['DE 303'], HUMA),

  // Semester 5
  course('MATH 501', 'Mathematics V (Discrete Math)', [2, 2, 0], both(5)),
  course('DMET 501', 'Introduction to Media Engineering', [2, 2, 0], both(5), ['CSEN 202']),
  course('CSEN 501', 'Data Base I', [2, 2, 2], both(5)),
  course('CSEN 503', 'Introduction to Communication Networks', [2, 2, 0], both(5), ['CSEN 301']),
  course('CSEN 605', 'Digital System Design', [2, 2, 0], both(5)),
  course('CSEN 502', 'Theory of Computation', [4, 2, 0], csen(5), ['CSEN 202']),
  course(
    'DMET 502',
    'Computer Graphics',
    [2, 2, 2],
    [
      { major: DMET, semester: 5 },
      { major: CSEN, semester: 7 },
    ],
    ['CSEN 202', 'CSEN 301'],
  ),

  // Semester 6
  course('CSEN 601', 'Computer System Architecture', [2, 2, 2], both(6), ['ELCT 201', 'CSIS 402']),
  course('CSEN 602', 'Operating Systems', [2, 2, 0], both(6), ['CSEN 301']),
  course('MNGT 601', 'Introduction to Management', [2, 0, 0], both(6), [], HUMA),
  course('DMET 602', 'Network and Media Lab', [2, 0, 2], both(6), ['CSEN 503']),
  course('CSEN 603', 'Software Engineering', [2, 0, 2], csen(6)),
  course('CSEN 604', 'Data Bases II', [2, 0, 2], csen(6), ['CSEN 501']),
  course('DMET 601', 'Web Technologies and Usability', [2, 0, 2], dmet(6), ['CSEN 202']),
  course('DMET 603', 'Digital Signal Processing', [2, 2, 0], dmet(6), ['COMM 401']),

  // Semester 7
  course('CSEN 701', 'Embedded System Architecture', [3, 2, 0], both(7)),
  course('CSEN 703', 'Analysis and Design of Algorithms', [2, 2, 0], csen(7)),
  course('CSEN 702', 'Microprocessors', [3, 2, 0], csen(7), ['CSEN 601']),
  course('CSEN 704', 'Advanced Computer Lab', [0, 0, 4], csen(7)),
  course('DMET 702', 'Visualization and Animation', [3, 2, 2], dmet(7), [
    'CSEN 202',
    'CSEN 301',
    'DMET 502',
  ]),
  course('DMET 703', 'Video and Audio Technology', [2, 2, 0], dmet(7), ['DMET 603']),
  course('DMET 704', 'Multimedia and Networking', [2, 2, 0], dmet(7), ['CSEN 503']),
  course('DMET 706', 'Advanced Media Lab', [0, 0, 4], dmet(7)),

  // Semester 8 is the bachelor project (no courses in the sheet).

  // Semester 9
  course('DMET 901', 'Computer Vision', [2, 2, 0], both(9), ['DMET 502']),
  course('CSEN 901', 'Artificial Intelligence', [2, 2, 0], csen(9), ['CSEN 301']),
  course('CSEN 903', 'Advanced Computer Lab', [0, 0, 4], csen(9)),
  course('DMET 902', 'Advanced Video Processing', [2, 2, 0], dmet(9), ['DMET 603', 'DMET 703']),
  course('DMET 904', 'Advanced Media Lab', [0, 0, 4], dmet(9)),

  // Semester 10
  course('HUMA 1001', 'Project Management', [2, 2, 0], both(10), [], HUMA),
  course('SEM 1001', 'Seminar', [2, 0, 0], both(10), [], HUMA),
  course('CSEN 1001', 'Computer and Network Security', [2, 2, 0], csen(10)),
  course('CSEN 1002', 'Advanced Computer Lab', [0, 0, 4], csen(10)),
  course('CSEN 1003', 'Compiler', [2, 2, 0], csen(10), ['CSEN 502']),
  course('DMET 1001', 'Image Processing', [2, 2, 0], dmet(10), ['DMET 603']),
  course('DMET 1002', 'Advanced Media Lab', [0, 0, 4], dmet(10)),
  course('DMET 1003', 'Audio and Acoustics', [2, 2, 0], dmet(10), ['DMET 603', 'COMM 401']),
]

// The sheet lists "Elective I/II" slots in semesters 9-10 without naming them; the
// Evaluation DB sheet asks for 10 electives. Open to both majors, no fixed semester.
const elective = (code, name, prerequisites = []) =>
  course(
    code,
    name,
    [2, 2, 0],
    [
      { major: CSEN, semester: null },
      { major: DMET, semester: null },
    ],
    prerequisites,
    COURSE_TYPES.ELECTIVE,
  )

export const ELECTIVES = [
  elective('CSEN 911', 'Machine Learning', ['MATH 401']),
  elective('CSEN 912', 'Natural Language Processing', ['CSEN 901']),
  elective('CSEN 913', 'Cloud Computing', ['CSEN 602']),
  elective('CSEN 914', 'Distributed Systems', ['CSEN 602']),
  elective('CSEN 915', 'Mobile Application Development', ['CSEN 401']),
  elective('CSEN 916', 'Data Mining', ['CSEN 501']),
  elective('DMET 911', 'Game Development', ['DMET 502']),
  elective('DMET 912', 'Augmented and Virtual Reality', ['DMET 502']),
  elective('DMET 913', 'Human-Computer Interaction'),
  elective('DMET 914', '3D Modelling and Rendering', ['DMET 502']),
]
