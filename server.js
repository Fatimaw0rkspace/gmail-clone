
require("dotenv").config();

const express = require("express");
const session = require("express-session");
const { google } = require("googleapis");
const path = require("path");
const fs = require("fs");
const { randomUUID } = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
// SHORT-TERM GMAIL EMAIL CACHE
const emailCache = new Map();
const EMAIL_CACHE_TTL = 60 * 1000; // 60 seconds

function getEmailCacheKey(sessionId, folder) {
    return `${sessionId}:${folder}`;
}

function clearEmailCache(sessionId) {
    const prefix = `${sessionId}:`;

    for (const key of emailCache.keys()) {
        if (key.startsWith(prefix)) {
            emailCache.delete(key);
        }
    }
}
// DEADLINE TRACKER STORAGE

const deadlinesFile = path.join(__dirname, "deadlines.json");

function readDeadlines() {
    try {
        if (!fs.existsSync(deadlinesFile)) {
            fs.writeFileSync(deadlinesFile, "[]", "utf8");
        }

        return JSON.parse(fs.readFileSync(deadlinesFile, "utf8"));
    } catch (error) {
        console.error("Could not read deadlines:", error.message);
        return [];
    }
}

function saveDeadlines(deadlines) {
    fs.writeFileSync(
        deadlinesFile,
        JSON.stringify(deadlines, null, 2),
        "utf8"
    );
}
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

app.use(
    session({
        secret: "gmail-clone-local-session-secret",
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            secure: false,
            maxAge: 24 * 60 * 60 * 1000
        }
    })
);


// LOGIN PAGE AND PROTECTED INBOX

app.get("/", (req, res) => {
    console.log("Homepage session:", req.sessionID);
    console.log("Gmail tokens exist:", !!req.session.tokens);

    if (req.session.tokens) {
        return res.sendFile(path.join(__dirname, "index.html"));
    }
    return res.sendFile(path.join(__dirname, "login.html"));
});

// Prevent opening the inbox directly without login
app.get("/index.html", (req, res) => {
    if (!req.session.tokens) {
        return res.redirect("/");
    }

    res.sendFile(path.join(__dirname, "index.html"));
});

// Serve CSS, JavaScript and other project files
app.use(express.static(__dirname));


const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
);

const SCOPES = [
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/gmail.send"
];

// EXTRACT TEXT FROM GMAIL MESSAGE

function extractEmailBody(payload) {
    const plainText = [];
    const htmlText = [];

    function processPart(part) {
        if (!part) return;

        const mimeType = part.mimeType || "";
        const data = part.body?.data;

        if (data) {
            const decoded = Buffer
                .from(data, "base64url")
                .toString("utf8");

            if (mimeType === "text/plain") {
                plainText.push(decoded);
            } else if (mimeType === "text/html") {
                htmlText.push(decoded);
            }
        }

        if (part.parts) {
            part.parts.forEach(processPart);
        }
    }

    processPart(payload);

    // Prefer plain text when available
    if (plainText.length > 0) {
        return plainText.join("\n");
    }

    // Otherwise, convert HTML email content to readable text
    return htmlText
        .join("\n")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/\s+/g, " ")
        .trim();
}


// Check that credentials are present
if (
    !process.env.GOOGLE_CLIENT_ID ||
    !process.env.GOOGLE_CLIENT_SECRET ||
    !process.env.GOOGLE_REDIRECT_URI
) {
    console.error("Missing Google OAuth settings in .env file.");
    process.exit(1);
}

// Start Google sign-in
app.get("/auth/google", (req, res) => {
    const url = oauth2Client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: SCOPES
    });

    res.redirect(url);
});

// Google redirects back here
app.get("/oauth2callback", async (req, res) => {
    try {
        const { code } = req.query;

        if (!code) {
            return res.status(400).send("Google authorization code is missing.");
        }

        const { tokens } = await oauth2Client.getToken(code);

        req.session.tokens = tokens;

        res.redirect("/?connected=true");
    } catch (error) {
        console.error("Google authentication error:", error.message);
        res.status(500).send("Google authentication failed. Check the server terminal.");
    }
});

// Check whether Gmail is connected
app.get("/api/user", async (req, res) => {
    try {
        if (!req.session.tokens) {
            return res.status(401).json({
                connected: false,
                message: "Gmail is not connected."
            });
        }

        oauth2Client.setCredentials(req.session.tokens);

        const gmail = google.gmail({
            version: "v1",
            auth: oauth2Client
        });

        const profile = await gmail.users.getProfile({
            userId: "me"
        });

        req.session.tokens = oauth2Client.credentials;

        res.json({
            connected: true,
           email: profile.data.emailAddress
        });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ message: "Could not load Gmail profile." });
    }
});


// Get emails from the selected Gmail folder

app.get("/api/emails", async (req, res) => {
    try {
        if (!req.session.tokens) {
            return res.status(401).json({
                message: "Connect Gmail first."
            });
        }

        const folder = req.query.folder || "Inbox";
        const cacheKey = getEmailCacheKey(req.sessionID, folder);

        // Return cached emails if they are still fresh.
        const cached = emailCache.get(cacheKey);

        if (cached && Date.now() - cached.time < EMAIL_CACHE_TTL) {
            return res.json(cached.data);
        }

        oauth2Client.setCredentials(req.session.tokens);

        const gmail = google.gmail({
            version: "v1",
            auth: oauth2Client
        });

        const getHeader = (headers, name) => {
            const header = (headers || []).find(
                h => (h.name || "").toLowerCase() === name.toLowerCase()
            );

            return header ? header.value : "";
        };

        // DRAFTS
        if (folder === "Drafts") {
            const draftResponse = await gmail.users.drafts.list({
                userId: "me",
                maxResults: 15
            });

            const drafts = draftResponse.data.drafts || [];
            const emails = [];

            // Fetch drafts in groups of five.
            for (let i = 0; i < drafts.length; i += 5) {
                const batch = drafts.slice(i, i + 5);

                const results = await Promise.all(
                    batch.map(draft =>
                        gmail.users.drafts.get({
                            userId: "me",
                            id: draft.id,
                            format: "metadata"
                        })
                    )
                );

                results.forEach((result, index) => {
                    const message = result.data.message;
                    if (!message) return;

                    const headers = message.payload?.headers || [];

                    emails.push({
                        id: message.id,
                        draftId: batch[index].id,
                        threadId: message.threadId,
                        from: getHeader(headers, "From"),
                        to: getHeader(headers, "To"),
                        subject: getHeader(headers, "Subject") || "(No subject)",
                        date: getHeader(headers, "Date"),
                        snippet: message.snippet || "",
                        unread: false,
                        starred: false,
                        folder: "Drafts",
                        category: "Primary"
                    });
                });
            }

            req.session.tokens = oauth2Client.credentials;

            emailCache.set(cacheKey, {
                data: emails,
                time: Date.now()
            });

            return res.json(emails);
        }

        const folderLabels = {
            "Inbox": ["INBOX"],
            "Starred": ["STARRED"],
            "Sent": ["SENT"],
            "Spam": ["SPAM"],
            "Trash": ["TRASH"],
            "Important": ["IMPORTANT"]
        };

       const listOptions = {
    userId: "me",
    maxResults: 15
};

        if (folderLabels[folder]) {
            listOptions.labelIds = folderLabels[folder];
        } else if (folder === "All Mail") {
            listOptions.q = "-in:spam -in:trash";
        } else if (folder === "Snoozed") {
            return res.json([]);
        } else {
            return res.status(400).json({
                message: "Unknown email folder."
            });
        }

        const response = await gmail.users.messages.list(listOptions);
        const messageIds = response.data.messages || [];
        const emails = [];

        // Fetch message details in groups of five.
        for (let i = 0; i < messageIds.length; i += 5) {
            const batch = messageIds.slice(i, i + 5);

            const batchEmails = await Promise.all(
                batch.map(async item => {
                    const result = await gmail.users.messages.get({
                        userId: "me",
                        id: item.id,
                        format: "metadata",
                        metadataHeaders: [
                            "From",
                            "To",
                            "Subject",
                            "Date"
                        ]
                    });

                    const headers = result.data.payload?.headers || [];
                    const labels = result.data.labelIds || [];

                    let category = "Primary";

                    if (labels.includes("CATEGORY_SOCIAL")) {
                        category = "Social";
                    } else if (labels.includes("CATEGORY_PROMOTIONS")) {
                        category = "Promotions";
                    }

                    return {
                        id: result.data.id,
                        threadId: result.data.threadId,
                        from: getHeader(headers, "From"),
                        to: getHeader(headers, "To"),
                        subject: getHeader(headers, "Subject") || "(No subject)",
                        date: getHeader(headers, "Date"),
                        snippet: result.data.snippet || "",
                        unread: labels.includes("UNREAD"),
                        starred: labels.includes("STARRED"),
                        folder,
                        category
                    };
                })
            );

            emails.push(...batchEmails);
        }

        req.session.tokens = oauth2Client.credentials;

        // Save successful results for 60 seconds.
        emailCache.set(cacheKey, {
            data: emails,
            time: Date.now()
        });

        return res.json(emails);

    } catch (error) {
        console.error("Email loading error:", error.message);
        console.error(
            "GMAIL API DETAILS:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            message: "Could not load emails."
        });
    }
});




// GET FULL EMAIL CONTENT FOR DEADLINE DETECTION


app.get("/api/emails/deadline-scan", async (req, res) => {
    try {
        if (!req.session.tokens) {
            return res.status(401).json({
                message: "Connect Gmail first."
            });
        }

        oauth2Client.setCredentials(req.session.tokens);

        const gmail = google.gmail({
            version: "v1",
            auth: oauth2Client
        });

        const response = await gmail.users.messages.list({
            userId: "me",
            maxResults: 10,
            labelIds: ["INBOX"]
        });

        const messageIds = response.data.messages || [];
        const emails = [];

        for (let i = 0; i < messageIds.length; i += 3) {
            const batch = messageIds.slice(i, i + 3);

            const results = await Promise.all(
                batch.map(item =>
                    gmail.users.messages.get({
                        userId: "me",
                        id: item.id,
                        format: "full"
                    })
                )
            );

            results.forEach(result => {
                const headers = result.data.payload?.headers || [];

                const getHeader = name => {
                    const header = headers.find(
                        h => (h.name || "").toLowerCase() === name.toLowerCase()
                    );

                    return header ? header.value : "";
                };

                emails.push({
                    id: result.data.id,
                    subject: getHeader("Subject"),
                    from: getHeader("From"),
                    date: getHeader("Date"),
                    body: extractEmailBody(result.data.payload)
                });
            });
        }

        req.session.tokens = oauth2Client.credentials;

        return res.json({
            success: true,
            total: emails.length,
            emails
        });

    } catch (error) {
        console.error("Deadline email scan error:", error.message);

        return res.status(500).json({
            message: "Could not scan Gmail messages."
        });
    }
});


console.log("DEADLINE SCANNER ROUTE REGISTERED");

// Send a basic email
app.post("/api/send", async (req, res) => {
    try {
        if (!req.session.tokens) {
            return res.status(401).json({ message: "Connect Gmail first." });
        }

        const { to, subject, body } = req.body;

        if (!to || !subject) {
            return res.status(400).json({
                message: "Recipient and subject are required."
            });
        }

        oauth2Client.setCredentials(req.session.tokens);

        const gmail = google.gmail({
            version: "v1",
            auth: oauth2Client
        });

        const message = [
            `To: ${to}`,
            `Subject: ${subject}`,
            "MIME-Version: 1.0",
            "Content-Type: text/plain; charset=utf-8",
            "",
            body || ""
        ].join("\r\n");

        const encodedMessage = Buffer
            .from(message)
            .toString("base64url");

        const result = await gmail.users.messages.send({
            userId: "me",
            requestBody: {
                raw: encodedMessage
            }
        });

       req.session.tokens = oauth2Client.credentials;
clearEmailCache(req.sessionID);

res.json({
    success: true,
    messageId: result.data.id
});
    } catch (error) {
        console.error(error.message);
        res.status(500).json({
            message: "Email could not be sent."
        });
    }
});


// ================================
// DEADLINE TRACKER API
// ================================

// Get all saved deadlines
app.get("/api/deadlines", (req, res) => {
    res.json(readDeadlines());
});

// Add a new deadline
app.post("/api/deadlines", (req, res) => {
    const { title, dueDate, sourceMessageId, sourceSubject } = req.body;

    if (!title || !title.trim() || !dueDate) {
        return res.status(400).json({
            message: "Deadline title and date are required."
        });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        Number.isNaN(Date.parse(dueDate)) ||
        new Date(dueDate).toISOString().slice(0, 10) !== dueDate) {
        return res.status(400).json({
            message: "Please provide a valid deadline date."
        });
    }

    const deadlines = readDeadlines();

    const newDeadline = {
        id: randomUUID(),
        title: title.trim(),
        dueDate,
        sourceMessageId: sourceMessageId || "",
        sourceSubject: sourceSubject || "",
        completed: false,
        createdAt: new Date().toISOString()
    };

    deadlines.push(newDeadline);
    saveDeadlines(deadlines);

    res.status(201).json(newDeadline);
});

// Update a deadline
app.patch("/api/deadlines/:id", (req, res) => {
    const deadlines = readDeadlines();

    const deadline = deadlines.find(
        item => item.id === req.params.id
    );

    if (!deadline) {
        return res.status(404).json({
            message: "Deadline not found."
        });
    }

    const { title, dueDate, completed } = req.body;

    if (title !== undefined) {
        if (typeof title !== "string" || !title.trim()) {
            return res.status(400).json({
                message: "Deadline title cannot be empty."
            });
        }

        deadline.title = title.trim();
    }

    if (dueDate !== undefined) {
        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
            Number.isNaN(Date.parse(dueDate)) ||
            new Date(dueDate).toISOString().slice(0, 10) !== dueDate
        ) {
            return res.status(400).json({
                message: "Please provide a valid deadline date."
            });
        }

        deadline.dueDate = dueDate;
    }

    if (completed !== undefined) {
        deadline.completed = Boolean(completed);
    }

    saveDeadlines(deadlines);
    res.json(deadline);
});

// Delete a deadline
app.delete("/api/deadlines/:id", (req, res) => {
    const deadlines = readDeadlines();

    const updatedDeadlines = deadlines.filter(
        item => item.id !== req.params.id
    );

    if (updatedDeadlines.length === deadlines.length) {
        return res.status(404).json({
            message: "Deadline not found."
        });
    }

    saveDeadlines(updatedDeadlines);

    res.json({ success: true });
});


// Sign out of the connected session
app.post("/api/logout", (req, res) => {
    req.session.destroy(() => {
        res.json({ success: true });
    });
});

// ARCHIVE, SPAM AND DELETE EMAILS

app.post("/api/emails/:id/action", async (req, res) => {
    try {
        if (!req.session.tokens) {
            return res.status(401).json({
                error: "Please connect Gmail first."
            });
        }

        const { id } = req.params;
        const { action } = req.body;

        oauth2Client.setCredentials(req.session.tokens);

        const gmail = google.gmail({
            version: "v1",
            auth: oauth2Client
        });

        if (action === "archive") {
            await gmail.users.messages.modify({
                userId: "me",
                id: id,
                requestBody: {
                    removeLabelIds: ["INBOX"]
                }
            });
        }

        else if (action === "spam") {
            await gmail.users.messages.modify({
                userId: "me",
                id: id,
                requestBody: {
                    addLabelIds: ["SPAM"],
                    removeLabelIds: ["INBOX"]
                }
            });
        }

        else if (action === "delete") {
            await gmail.users.messages.trash({
                userId: "me",
                id: id
            });
        }

        else {
            return res.status(400).json({
                error: "Invalid email action."
            });
        }

        req.session.tokens = oauth2Client.credentials;
clearEmailCache(req.sessionID);

res.json({
    success: true,
    message: "Email action completed."
});

    } catch (error) {
        console.error("Email action error:", error);
        console.error("GMAIL API ERROR DETAILS:", error.response?.data || error.message);

        res.status(500).json({
            error: "Could not perform the email action."
        });
    }
});



app.listen(PORT, () => {
    console.log(`Gmail Clone running at http://localhost:${PORT}`);
});
