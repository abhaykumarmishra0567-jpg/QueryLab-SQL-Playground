"use strict";

const seed = `
CREATE TABLE departments (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);
CREATE TABLE employees (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    department_id INTEGER REFERENCES departments(id),
    salary INTEGER NOT NULL,
    hired TEXT NOT NULL
);
CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    department_id INTEGER REFERENCES departments(id),
    budget INTEGER NOT NULL
);
INSERT INTO departments VALUES (1,'Engineering'),(2,'Design'),(3,'Marketing'),(4,'Finance'),(5,'Research');
INSERT INTO employees VALUES
    (1,'Aarav',1,85000,'2023-02-15'),(2,'Isha',2,67000,'2024-01-10'),
    (3,'Kabir',1,92000,'2022-06-01'),(4,'Meera',3,55000,'2024-03-20'),
    (5,'Rohan',4,74000,'2023-07-11'),(6,'Ananya',2,71000,'2022-09-05'),
    (7,'Dev',1,61000,'2025-04-17'),(8,'Sana',3,63000,'2023-11-28'),
    (9,'Arjun',4,80000,'2021-08-12'),(10,'Nisha',1,105000,'2021-02-08');
INSERT INTO projects VALUES (1,'Platform',1,250000),(2,'Brand redesign',2,90000),
    (3,'Launch campaign',3,120000),(4,'Automation',1,150000),(5,'Forecasting',4,80000);
`;

const exercises = [
    { title: "Select all employees", level: "Beginner", prompt: "Return all columns from employees.", answer: "SELECT * FROM employees;", hint: "Use SELECT * FROM employees." },
    { title: "Filter by salary", level: "Beginner", prompt: "Return name and salary for employees earning at least 80,000.", answer: "SELECT name, salary FROM employees WHERE salary >= 80000;", hint: "Use WHERE with >=." },
    { title: "Join employee departments", level: "Intermediate", prompt: "Return employee name and department name for every employee.", answer: "SELECT e.name, d.name FROM employees e JOIN departments d ON e.department_id = d.id;", hint: "Join on department_id = id." },
    { title: "Average salary by department", level: "Intermediate", prompt: "Return department name and average salary for each department with employees.", answer: "SELECT d.name, AVG(e.salary) FROM departments d JOIN employees e ON d.id = e.department_id GROUP BY d.id;", hint: "Use AVG and GROUP BY." },
    { title: "Top three salaries", level: "Beginner", prompt: "Return name and salary of the three highest-paid employees, highest first.", answer: "SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 3;", ordered: true, hint: "ORDER BY salary DESC LIMIT 3." },
    { title: "Departments with no employees", level: "Intermediate", prompt: "Return department names that have no employees.", answer: "SELECT d.name FROM departments d LEFT JOIN employees e ON d.id=e.department_id WHERE e.id IS NULL;", hint: "LEFT JOIN and IS NULL." },
    { title: "Above-average earners", level: "Intermediate", prompt: "Return employee name and salary for employees paid above the overall average.", answer: "SELECT name, salary FROM employees WHERE salary > (SELECT AVG(salary) FROM employees);", hint: "Use a scalar subquery in WHERE." },
    { title: "Rank salaries", level: "Advanced", prompt: "Return name, salary and descending salary rank using DENSE_RANK, ordered by rank.", answer: "SELECT name, salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS rank FROM employees ORDER BY rank;", ordered: true, hint: "DENSE_RANK() OVER (ORDER BY salary DESC)." }
];

if (typeof module !== "undefined") module.exports = { seed, exercises };
