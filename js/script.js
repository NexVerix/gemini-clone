const typingForm = document.querySelector(".typing-form");
const chatContainer = document.querySelector(".chat-list");
const suggestions = document.querySelectorAll(".suggestion");
const toggleThemeButton = document.querySelector("#theme-toggle-button");
const deleteChatButton = document.querySelector("#delete-chat-button");

// State variables
let userMessage = null;
let isResponseGenerating = false;

// Load theme and chat data from local storage
const loadDataFromLocalstorage = () => {
  const savedChats = localStorage.getItem("saved-chats");
  const isLightMode =
    localStorage.getItem("themeColor") === "light_mode";

  document.body.classList.toggle(
    "light_mode",
    isLightMode
  );

  toggleThemeButton.innerText =
    isLightMode ? "dark_mode" : "light_mode";

  chatContainer.innerHTML = savedChats || "";

  document.body.classList.toggle(
    "hide-header",
    !!savedChats
  );

  chatContainer.scrollTo(
    0,
    chatContainer.scrollHeight
  );
};

// Create a message element
const createMessageElement = (content, ...classes) => {
  const div = document.createElement("div");

  div.classList.add("message", ...classes);
  div.innerHTML = content;

  return div;
};

// Typing animation
const showTypingEffect = (
  text,
  textElement,
  incomingMessageDiv
) => {
  const words = text.split(" ");

  let currentWordIndex = 0;

  const typingInterval = setInterval(() => {
    textElement.innerText +=
      (currentWordIndex === 0 ? "" : " ") +
      words[currentWordIndex++];

    incomingMessageDiv
      .querySelector(".icon")
      .classList.add("hide");

    if (currentWordIndex === words.length) {
      clearInterval(typingInterval);

      isResponseGenerating = false;

      incomingMessageDiv
        .querySelector(".icon")
        .classList.remove("hide");

      localStorage.setItem(
        "saved-chats",
        chatContainer.innerHTML
      );
    }

    chatContainer.scrollTo(
      0,
      chatContainer.scrollHeight
    );
  }, 75);
};

// Generate AI response using Vercel API
const generateAPIResponse = async (
  incomingMessageDiv
) => {
  const textElement =
    incomingMessageDiv.querySelector(".text");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message: userMessage
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Failed to get response"
      );
    }

    const apiResponse =
      data.reply.replace(
        /\*\*(.*?)\*\*/g,
        "$1"
      );

    showTypingEffect(
      apiResponse,
      textElement,
      incomingMessageDiv
    );
  } catch (error) {
    isResponseGenerating = false;

    textElement.innerText = error.message;

    incomingMessageDiv.classList.add("error");
  } finally {
    incomingMessageDiv.classList.remove("loading");
  }
};

// Loading animation
const showLoadingAnimation = () => {
  const html = `
    <div class="message-content">
      <img class="avatar" src="images/gemini.svg" alt="Gemini avatar">
      <p class="text"></p>

      <div class="loading-indicator">
        <div class="loading-bar"></div>
        <div class="loading-bar"></div>
        <div class="loading-bar"></div>
      </div>
    </div>

    <span onclick="copyMessage(this)"
      class="icon material-symbols-rounded">
      content_copy
    </span>
  `;

  const incomingMessageDiv =
    createMessageElement(
      html,
      "incoming",
      "loading"
    );

  chatContainer.appendChild(
    incomingMessageDiv
  );

  chatContainer.scrollTo(
    0,
    chatContainer.scrollHeight
  );

  generateAPIResponse(
    incomingMessageDiv
  );
};

// Copy message
const copyMessage = (copyButton) => {
  const messageText =
    copyButton.parentElement
      .querySelector(".text")
      .innerText;

  navigator.clipboard.writeText(
    messageText
  );

  copyButton.innerText = "done";

  setTimeout(() => {
    copyButton.innerText =
      "content_copy";
  }, 1000);
};

// Make function globally available
window.copyMessage = copyMessage;

// Send user message
const handleOutgoingChat = () => {
  userMessage =
    typingForm
      .querySelector(".typing-input")
      .value
      .trim() || userMessage;

  if (
    !userMessage ||
    isResponseGenerating
  ) {
    return;
  }

  isResponseGenerating = true;

  const html = `
    <div class="message-content">
      <img class="avatar"
        src="images/user.jpg"
        alt="User avatar">

      <p class="text"></p>
    </div>
  `;

  const outgoingMessageDiv =
    createMessageElement(
      html,
      "outgoing"
    );

  outgoingMessageDiv
    .querySelector(".text")
    .innerText = userMessage;

  chatContainer.appendChild(
    outgoingMessageDiv
  );

  typingForm.reset();

  document.body.classList.add(
    "hide-header"
  );

  chatContainer.scrollTo(
    0,
    chatContainer.scrollHeight
  );

  setTimeout(
    showLoadingAnimation,
    500
  );
};

// Theme toggle
toggleThemeButton.addEventListener(
  "click",
  () => {
    const isLightMode =
      document.body.classList.toggle(
        "light_mode"
      );

    localStorage.setItem(
      "themeColor",
      isLightMode
        ? "light_mode"
        : "dark_mode"
    );

    toggleThemeButton.innerText =
      isLightMode
        ? "dark_mode"
        : "light_mode";
  }
);

// Delete chat
deleteChatButton.addEventListener(
  "click",
  () => {
    if (
      confirm(
        "Are you sure you want to delete all chats?"
      )
    ) {
      localStorage.removeItem(
        "saved-chats"
      );

      chatContainer.innerHTML = "";

      document.body.classList.remove(
        "hide-header"
      );
    }
  }
);

// Suggestion buttons
suggestions.forEach((suggestion) => {
  suggestion.addEventListener(
    "click",
    () => {
      userMessage =
        suggestion.querySelector(
          ".text"
        ).innerText;

      handleOutgoingChat();
    }
  );
});

// Form submit
typingForm.addEventListener(
  "submit",
  (e) => {
    e.preventDefault();

    handleOutgoingChat();
  }
);

// Initialize
loadDataFromLocalstorage();
