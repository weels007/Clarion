02
Project summary

One-liner
Describe the project in one line
A fact desk on GenLayer: lock a reward behind a question and the exact rule a cited page must meet; the contract reads that page itself, and pays the first answer that proves it.

178/180

03
Project overview

Description
What is this project?
Explain what the project does, who it is for, and what makes it useful.

Clarion is a paid fact desk. An asker locks a reward behind a question and the exact rule that makes an answer valid. Anyone but the asker answers with one short claim and one public URL. A review fetches that page inside one non-deterministic block, strips and truncates it, fences it as untrusted data, and asks a model for strict JSON: verdict, confidence, reason. Validators agree on the verdict only, and deterministic code decides the money: VERIFIED awards one reward in the same transaction, while a duplicate source, a late answer, or a closed question never pays. If nothing is ever proven, the asker takes the reward back after the deadline. It is for analysts, journalists and small teams who need one public fact pinned down, and for anyone willing to be paid for proving it, without trusting the answerer or a platform.

833/1000

04
Demo video

Show it in action
Demo URL (YouTube or X) · optional
None recorded yet: there is no demo video for this build, so the how-to below is the path to follow.

05
How-to

Write the exact path
01
Optional heading
Read the desk, then answer one question
Instruction
Explain exactly what the visitor should do.

1. Open the desk. The landing page reads Studionet (chain 61999) live and shows §01, e.g. 4 questions, 1 awarded, 0 expired, 1 GEN paid.
2. Open Questions — the board — and pick an OPEN question. To start your own, use Ask a question: one question (280 characters at most), the exact rule a cited page must meet (700 at most), a deadline from one hour to thirty days out, and the reward to lock.
3. Answer a question you did not ask. Connect a browser wallet first (the site offers to switch or add Studionet; no key leaves the browser), then file one claim (500 characters at most) and one public http(s) URL (500 at most). One answer per wallet, before the deadline.
4. Review that answer. The contract fetches the page, a model applies the asker's rule, validators agree on the verdict, and the first VERIFIED verdict pays. The refusal text of a rejected call is on chain in the transaction receipt.
5. Open My desk. It shows the credit the verdict created, and Withdraw sends that credit to the wallet and zeroes it before it sends.

06
Review verification

Prove the path works
Expected verification outcome
Describe what the steward should see after following the instructions, such as a newly generated contract address.

Section 01 shows live figures from the desk (this run: 4 questions, 1 awarded, 0 expired, 1 GEN paid); the board lists q-4 and q-3 OPEN, q-2 CANCELLED, q-1 AWARDED. A question page shows its rule, reward, deadline, every answer with its verdict and reason, an answer form. With a wallet, filing an answer adds one SUBMITTED answer; a review returns a verdict and reason (404 means UNVERIFIABLE, unsupported means REJECTED); a VERIFIED verdict shows in My desk as 1 GEN, and Withdraw clears it to 0.

498/500 · Visible only to the project owner and stewards
Contract links are optional
Add exact contract address URLs from a supported GenLayer explorer.
Contract link 1 (optional)
https://explorer-studio.genlayer.com/address/0x69E21898807e3321Ed7D9B88eBE35eBe156aC526
