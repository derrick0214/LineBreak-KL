# Prompts for Claude Code

## Paste this the first time

```
I want to build a hackathon project called LineBreak KL. All the material is in this folder.

Do not write code yet. Read CLAUDE.md, docs/PLAN.md and docs/FINDINGS.md in that order, then look at data/ and reference/.
After reading, run the tests in reference/ first to make sure the data is fine.

Then tell me in simple words:
1. What you understand the project to be, in at most three sentences
2. Whether you found contradictions or gaps in the material
3. How you plan to do stage 1, and which files there will be

Start stage 1 only after I agree.

Rules:
- One stage at a time. Do not go on before the pass mark in docs/PLAN.md is met.
- Results must match reference/expected.json and expected_plan.json. If they differ, fix your program, not the answers.
- After every stage, open the page, check a screenshot, then tell me how to see it and what is still lacking.
- Ask me first when unsure. Do not make up data.
- One git commit per finished stage. Do not push without my consent.
```

## Paste this for every later stage

```
I have looked at stage 1, it is fine. Now do stage 2.
Tell me your approach first, then start. When done, go through the pass marks in docs/PLAN.md one by one and tell me whether each is met.
```

Change the numbers to the current stage.

## Add this for stage 6

```
First use only exam/speech_practice.json to write and tune the prompt.
Then freeze it, change nothing more, and only then open exam/speech_blind.json and take the test once.
Tell me honestly how many the AI and the rules got right, and where they went wrong. Do not look at the answers and then change the prompt for another try.
```

## Add this for stage 2

```
This stage decides whether the project is striking enough. The picture matters more than features.
First make one still picture for me: the break has gone black and the columns at the two turn-back stations are at their tallest.
Animate it only once I am happy with it.
Do not make an ordinary dashboard, and do not make it look like a ready-made template.
```

## When the picture is not good enough

```
Show me a screenshot, then act as a very picky judge:
What do you see first? Is it clear within 3 seconds where the line broke? Which part looks like an ordinary template?
List the 3 worst problems, fix them and show me again.
```
