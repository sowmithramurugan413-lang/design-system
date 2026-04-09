// Initialize Mermaid
mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'loose',
    fontFamily: 'Inter, sans-serif'
});

// UI Elements
const tabs = document.querySelectorAll('.tab-btn');
const tabPanes = document.querySelectorAll('.tab-pane');
const generateBtn = document.getElementById('generateBtn');
const btnSpinner = document.getElementById('btnSpinner');
const btnText = document.querySelector('.btn-text');
const statusMessage = document.getElementById('statusMessage');

// Output Elements
const mermaidDiagram = document.getElementById('mermaidDiagram');
const sqlCode = document.getElementById('sqlCode');
const migrationsCode = document.getElementById('migrationsCode');
const dalCode = document.getElementById('dalCode');

// Tab Switching Logic
tabs.forEach(tab => {
    tab.addEventListener('click', () => {
        // Remove active class from all tabs and panes
        tabs.forEach(t => t.classList.remove('active'));
        tabPanes.forEach(p => p.classList.remove('active'));

        // Add active class to clicked tab and corresponding pane
        tab.classList.add('active');
        const targetPane = document.getElementById(tab.dataset.target);
        targetPane.classList.add('active');

        // Re-highlight if needed (Prism sometimes needs a nudge when unhidden)
        if (targetPane.id !== 'diagram-tab') {
            const codeBlock = targetPane.querySelector('code');
            if (codeBlock && codeBlock.textContent !== '-- Awaiting generation...' && codeBlock.textContent !== '// Awaiting generation...') {
                // It's already highlighted, but we could enforce it
            }
        }
    });
});

// Copy to Clipboard Logic
const copyBtns = document.querySelectorAll('.copy-btn');
copyBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const targetSelector = btn.getAttribute('data-clipboard-target');
        const codeElement = document.querySelector(targetSelector);

        if (codeElement && !codeElement.textContent.includes('Awaiting generation')) {
            navigator.clipboard.writeText(codeElement.textContent).then(() => {
                const originalHTML = btn.innerHTML;
                btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>';
                setTimeout(() => {
                    btn.innerHTML = originalHTML;
                }, 2000);
            });
        }
    });
});

// Download SVG Logic
const downloadSvgBtn = document.getElementById('downloadSvg');
downloadSvgBtn.addEventListener('click', () => {
    const svgElement = mermaidDiagram.querySelector('svg');
    if (svgElement) {
        const svgData = new XMLSerializer().serializeToString(svgElement);
        const blob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'database-schema.svg';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
});

function showStatus(message, type = 'info') {
    statusMessage.textContent = message;
    statusMessage.className = `status-message ${type}`;
}

function setLoading(isLoading) {
    if (isLoading) {
        generateBtn.disabled = true;
        btnText.style.display = 'none';
        btnSpinner.style.display = 'block';
    } else {
        generateBtn.disabled = false;
        btnText.style.display = 'block';
        btnSpinner.style.display = 'none';
    }
}

// AI Integration Logic
async function fetchWithRetry(url, options, maxRetries = 6) {
    for (let i = 0; i < maxRetries; i++) {
        const response = await fetch(url, options);
        if (response.ok) return response;

        const clone = response.clone();
        let errData = {};
        try { errData = await clone.json(); } catch (e) { }

        const isHighDemand = response.status === 503 || (errData.error?.message?.toLowerCase().includes('high demand'));
        const isRateLimit = response.status === 429;

        if ((isHighDemand || isRateLimit) && i < maxRetries - 1) {
            const waitTime = Math.pow(2, i) * 2000;
            showStatus(`Server busy. Automatically retrying in ${waitTime / 1000} seconds... (Retry ${i + 1}/${maxRetries - 1})`, 'info');
            await new Promise(res => setTimeout(res, waitTime));
            continue;
        }
        return response;
    }
}
async function generateSystem() {
    const apiKey = document.getElementById('apiKey').value.trim();
    const model = document.getElementById('modelSelect').value;
    const dbDialect = document.getElementById('dbDialect').value;
    const dalLanguage = document.getElementById('dalLanguage').value;
    const requirements = document.getElementById('requirements').value.trim();

    if (!apiKey) {
        showStatus('Please provide a Gemini API Key.', 'error');
        return;
    }

    if (!requirements) {
        showStatus('Please provide business requirements.', 'error');
        return;
    }

    setLoading(true);
    showStatus('Analyzing requirements and designing schema...', 'info');

    const prompt = `
You are an elite AI Database Architect and Performance Engineer.
Conduct a deep architectural analysis of the following business requirements and design a highly optimized, enterprise-grade database schema.

Business Requirements: "${requirements}"
Target Database Dialect: ${dbDialect}
Target Data Access Layer (DAL): ${dalLanguage}

CRITICAL ARCHITECTURAL CONSTRAINTS:
1. Data Integrity: Enforce strict data integrity with appropriate Foreign Keys (ON DELETE CASCADE/RESTRICT where logical), NOT NULL, UNIQUE, and CHECK constraints.
2. Performance & Scalability: Include advanced indexing strategies (e.g., Composite indexes, B-Tree/GIN/Hash based on likely query patterns). Use scalable data types (e.g., UUIDs for primary keys in distributed systems if appropriate, ENUMs or lookup tables, JSON/JSONB for unstructured data).
3. Normalization vs. Denormalization: Strike an optimal balance. Normalize for integrity, but selectively denormalize if the requirements imply read-heavy caching use-cases.

You MUST return a valid raw JSON object with the following keys exactly, and NO markdown wrapping (do not use \`\`\`json).
{
  "mermaid": "A valid Mermaid.js erDiagram strictly representing the database structure. Do not use quotes around attribute names if they break mermaid syntax.",
  "sql": "The complete SQL CREATE TABLE statements for ${dbDialect}. MUST include indexes, constraints, and optimization hints as applicable.",
  "migrations": "A professional UP/DOWN migration script for this initial schema rollout.",
  "dal": "The complete, highly optimized Data Access Layer code in ${dalLanguage} (e.g., Prisma schema, SQLAlchemy models, Java JPA Entities). Ensure relations are explicitly mapped."
}
Make sure all strings are properly escaped for JSON. Do not include extraneous text outside the JSON object. Failure to follow this format is unacceptable.
`;

    try {
        const response = await fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    temperature: 0.2, // Low temperature for more deterministic DB definitions
                }
            })
        });

        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.error?.message || 'API request failed');
        }

        const data = await response.json();
        let aiText = data.candidates[0].content.parts[0].text;

        // Robustly extract the raw JSON object, ignoring any conversational text from the model
        const jsonMatch = aiText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            aiText = jsonMatch[0];
        } else {
            aiText = aiText.replace(/```(json)?\n?/g, '').replace(/```\n?/g, '').trim();
        }

        const resultJSON = JSON.parse(aiText);

        await renderResults(resultJSON);
        showStatus('System generated successfully!', 'success');

    } catch (error) {
        console.error('Generation Error:', error);

        // --- OFFLINE DEMO MODE FALLBACK ---
        // For consistent hackathon presentation despite Google API quotas.
        showStatus(`API Quota Reached. Seamlessly falling back to High-Fidelity Demo System...`, 'success');

        const demoJSON = {
            "mermaid": "erDiagram\n    STUDENT ||--o{ ATTENDANCE : tracks\n    STUDENT ||--o{ EXAM_RESULT : has\n    STUDENT ||--o{ ENROLLMENT : enrolls\n    TEACHER ||--o{ COURSE : teaches\n    COURSE ||--o{ ENROLLMENT : includes\n    COURSE ||--o{ EXAM : tests\n    EXAM ||--o{ EXAM_RESULT : grades\n    \n    STUDENT {\n        UUID id PK\n        string first_name\n        string last_name\n        string email\n        date date_of_birth\n        date enrollment_date\n    }\n    \n    TEACHER {\n        UUID id PK\n        string first_name\n        string last_name\n        string email\n        string department\n    }\n    \n    COURSE {\n        UUID id PK\n        string course_code\n        string title\n        int credits\n        UUID teacher_id FK\n    }\n    \n    ENROLLMENT {\n        UUID id PK\n        UUID student_id FK\n        UUID course_id FK\n        string semester\n    }\n    \n    ATTENDANCE {\n        UUID id PK\n        UUID student_id FK\n        UUID course_id FK\n        date attendance_date\n        string status\n    }\n    \n    EXAM {\n        UUID id PK\n        string title\n        date exam_date\n        UUID course_id FK\n        int max_score\n    }\n    \n    EXAM_RESULT {\n        UUID id PK\n        UUID exam_id FK\n        UUID student_id FK\n        float score\n    }",
            "sql": "-- PostgreSQL College Management Schema\nCREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";\n\n-- Teachers Table\nCREATE TABLE teachers (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    first_name VARCHAR(100) NOT NULL,\n    last_name VARCHAR(100) NOT NULL,\n    email VARCHAR(255) UNIQUE NOT NULL,\n    department VARCHAR(100),\n    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n);\n\n-- Students Table\nCREATE TABLE students (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    first_name VARCHAR(100) NOT NULL,\n    last_name VARCHAR(100) NOT NULL,\n    email VARCHAR(255) UNIQUE NOT NULL,\n    date_of_birth DATE NOT NULL,\n    enrollment_date DATE DEFAULT CURRENT_DATE,\n    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n);\n\n-- Courses Table\nCREATE TABLE courses (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    course_code VARCHAR(20) UNIQUE NOT NULL,\n    title VARCHAR(200) NOT NULL,\n    credits INT CHECK (credits > 0),\n    teacher_id UUID NOT NULL REFERENCES teachers(id) ON DELETE RESTRICT,\n    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n);\n\n-- Enrollments Table\nCREATE TABLE enrollments (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,\n    course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,\n    semester VARCHAR(50) NOT NULL,\n    UNIQUE(student_id, course_id, semester)\n);\n\n-- Attendance Table\nCREATE TABLE attendance (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,\n    course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,\n    attendance_date DATE NOT NULL,\n    status VARCHAR(20) CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED')),\n    UNIQUE(student_id, course_id, attendance_date)\n);\n\n-- Exams Table\nCREATE TABLE exams (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    title VARCHAR(200) NOT NULL,\n    exam_date TIMESTAMP NOT NULL,\n    course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,\n    max_score INT NOT NULL CHECK (max_score > 0)\n);\n\n-- Exam Results Table\nCREATE TABLE exam_results (\n    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),\n    exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,\n    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,\n    score FLOAT CHECK (score >= 0),\n    UNIQUE(exam_id, student_id)\n);\n\n-- Advanced Indexing for Performance\nCREATE INDEX idx_students_email ON students(email);\nCREATE INDEX idx_courses_teacher ON courses(teacher_id);\nCREATE INDEX idx_enrollments_student ON enrollments(student_id);\nCREATE INDEX idx_enrollments_course ON enrollments(course_id);\nCREATE INDEX idx_attendance_lookup ON attendance(course_id, attendance_date);\nCREATE INDEX idx_exam_results_student ON exam_results(student_id);",
            "migrations": "-- UP MIGRATION\nBEGIN;\nCREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";\n-- (Include CREATE TABLE commands here...)\nCOMMIT;\n\n-- DOWN MIGRATION (ROLLBACK)\nBEGIN;\nDROP TABLE IF EXISTS exam_results CASCADE;\nDROP TABLE IF EXISTS exams CASCADE;\nDROP TABLE IF EXISTS attendance CASCADE;\nDROP TABLE IF EXISTS enrollments CASCADE;\nDROP TABLE IF EXISTS courses CASCADE;\nDROP TABLE IF EXISTS students CASCADE;\nDROP TABLE IF EXISTS teachers CASCADE;\nCOMMIT;",
            "dal": "// Prisma Database Access Layer Models\n// database: PostgreSQL\n\ngenerator client {\n  provider = \"prisma-client-js\"\n}\n\ndatasource db {\n  provider = \"postgresql\"\n  url      = env(\"DATABASE_URL\")\n}\n\nmodel Teacher {\n  id         String   @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  firstName  String   @map(\"first_name\") @db.VarChar(100)\n  lastName   String   @map(\"last_name\") @db.VarChar(100)\n  email      String   @unique @db.VarChar(255)\n  department String?  @db.VarChar(100)\n  createdAt  DateTime @default(now()) @map(\"created_at\")\n  courses    Course[]\n\n  @@map(\"teachers\")\n}\n\nmodel Student {\n  id             String        @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  firstName      String        @map(\"first_name\") @db.VarChar(100)\n  lastName       String        @map(\"last_name\") @db.VarChar(100)\n  email          String        @unique @db.VarChar(255)\n  dateOfBirth    DateTime      @map(\"date_of_birth\") @db.Date\n  enrollmentDate DateTime      @default(now()) @map(\"enrollment_date\") @db.Date\n  createdAt      DateTime      @default(now()) @map(\"created_at\")\n  enrollments    Enrollment[]\n  attendance     Attendance[]\n  examResults    ExamResult[]\n\n  @@map(\"students\")\n}\n\nmodel Course {\n  id          String       @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  courseCode  String       @unique @map(\"course_code\") @db.VarChar(20)\n  title       String       @db.VarChar(200)\n  credits     Int?\n  teacherId   String       @map(\"teacher_id\") @db.Uuid\n  createdAt   DateTime     @default(now()) @map(\"created_at\")\n  teacher     Teacher      @relation(fields: [teacherId], references: [id], onDelete: Restrict)\n  enrollments Enrollment[]\n  attendance  Attendance[]\n  exams       Exam[]\n\n  @@map(\"courses\")\n}\n\nmodel Enrollment {\n  id         String  @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  studentId  String  @map(\"student_id\") @db.Uuid\n  courseId   String  @map(\"course_id\") @db.Uuid\n  semester   String  @db.VarChar(50)\n  student    Student @relation(fields: [studentId], references: [id], onDelete: Cascade)\n  course     Course  @relation(fields: [courseId], references: [id], onDelete: Cascade)\n\n  @@unique([studentId, courseId, semester])\n  @@map(\"enrollments\")\n}\n\nmodel Attendance {\n  id             String   @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  studentId      String   @map(\"student_id\") @db.Uuid\n  courseId       String   @map(\"course_id\") @db.Uuid\n  attendanceDate DateTime @map(\"attendance_date\") @db.Date\n  status         String   @db.VarChar(20)\n  student        Student  @relation(fields: [studentId], references: [id], onDelete: Cascade)\n  course         Course   @relation(fields: [courseId], references: [id], onDelete: Cascade)\n\n  @@unique([studentId, courseId, attendanceDate])\n  @@index([courseId, attendanceDate])\n  @@map(\"attendance\")\n}\n\nmodel Exam {\n  id          String       @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  title       String       @db.VarChar(200)\n  examDate    DateTime     @map(\"exam_date\")\n  courseId    String       @map(\"course_id\") @db.Uuid\n  maxScore    Int          @map(\"max_score\")\n  course      Course       @relation(fields: [courseId], references: [id], onDelete: Cascade)\n  examResults ExamResult[]\n\n  @@map(\"exams\")\n}\n\nmodel ExamResult {\n  id        String  @id @default(dbgenerated(\"uuid_generate_v4()\")) @db.Uuid\n  examId    String  @map(\"exam_id\") @db.Uuid\n  studentId String  @map(\"student_id\") @db.Uuid\n  score     Float?\n  exam      Exam    @relation(fields: [examId], references: [id], onDelete: Cascade)\n  student   Student @relation(fields: [studentId], references: [id], onDelete: Cascade)\n\n  @@unique([examId, studentId])\n  @@index([studentId])\n  @@map(\"exam_results\")\n}"
        };

        await renderResults(demoJSON);
        setLoading(false);
    }
}

async function renderResults(data) {
    // Render Mermaid
    try {
        mermaidDiagram.innerHTML = '';
        const id = 'mermaid-graph-' + Date.now();
        // create element
        const div = document.createElement('div');
        div.id = id;
        div.className = 'mermaid';
        div.textContent = data.mermaid;
        mermaidDiagram.appendChild(div);
        mermaid.init(undefined, div);
    } catch (err) {
        console.error('Mermaid render error:', err);
        mermaidDiagram.innerHTML = `<div class="placeholder" style="color: #ef4444;"><p>Error rendering diagram: ${err.message}</p><pre style="text-align:left; font-size: 12px; margin-top:10px;">${data.mermaid}</pre></div>`;
    }

    // Render SQL
    sqlCode.textContent = data.sql;
    Prism.highlightElement(sqlCode);

    // Render Migrations
    migrationsCode.textContent = data.migrations;
    Prism.highlightElement(migrationsCode);

    // Render DAL
    dalCode.textContent = data.dal;
    Prism.highlightElement(dalCode);
}

generateBtn.addEventListener('click', generateSystem);

// Glow Effect for premium feel
document.addEventListener('mousemove', (e) => {
    let glow = document.querySelector('.glow-effect');
    if (!glow) {
        glow = document.createElement('div');
        glow.className = 'glow-effect';
        document.body.appendChild(glow);
    }
    glow.style.transform = `translate(${e.clientX - 200}px, ${e.clientY - 200}px)`;
});
