require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const bcrypt = require('bcryptjs');

const connectionString = process.env.DATABASE_URL || process.env.DIRECT_URL;
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main() {
  const email = 'student@activerecall.edu';
  const passwordHash = await bcrypt.hash('StudyPass123!', 10);

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: 'Demo Student',
      passwordHash,
    },
  });

  const existingSet = await prisma.studySet.findFirst({
    where: { userId: user.id, title: 'Operating Systems: Process Scheduling' },
  });

  if (!existingSet) {
    await prisma.studySet.create({
      data: {
        userId: user.id,
        title: 'Operating Systems: Process Scheduling',
        courseCode: 'CS-301',
        sourceType: 'PASTED_NOTES',
        sourceText: 'CPU scheduling algorithms include FCFS, SJF, Round Robin, and Priority scheduling.',
        summary: 'Core trade-offs between turnaround time, waiting time, and response time in CPU scheduling.',
        keyConcepts: ['Round Robin quantum', 'Convoy effect in FCFS', 'Preemptive vs non-preemptive'],
        flashcards: {
          create: [
            {
              front: 'What is the convoy effect in FCFS scheduling?',
              back: 'Short processes wait behind a long CPU-bound process, increasing average wait time.',
              mastery: 'NEW',
            },
          ],
        },
        quizQuestions: {
          create: [
            {
              question: 'Which scheduling algorithm uses a fixed time slice per process?',
              options: ['First-Come, First-Served', 'Round Robin', 'Shortest Job First', 'FIFO'],
              correctAnswer: 'Round Robin',
              explanation: 'Round Robin cycles through the ready queue using a set time quantum.',
            },
          ],
        },
      },
    });
  }

  console.log('Seed completed for:', user.email);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });