
import "dotenv/config";
import Groq from "groq-sdk";
import { tavily } from "@tavily/core";
import readline from "node:readline";

// 1. Initialize Groq
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

// 2. Initialize Tavily
const tavilyClient = tavily({
  apiKey: process.env.TAVILY_API_KEY
});

// 3. Select an available Groq model
const MODEL = "openai/gpt-oss-120b";

// 4. Define our actual JavaScript tool
async function searchWeb(query, maxResults) {
  console.log("\nSearching the web...");

  const response = await tavilyClient.search(query, {
    maxResults: Math.min(maxResults, 3),
    searchDepth: "basic",
    includeAnswer: true
  });

  return {
    answer: response.answer,
    results: response.results.map((item) => ({
      title: item.title,
      url: item.url,
      content: item.content
    }))
  };
}

// 5. Tell the LLM which tool is available
const tools = [
  {
    type: "function",
    function: {
      name: "search_web",
      description:
        "Search the internet for current information using Tavily.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The search query"
          },
          maxResults: {
            type: "number",
            description: "Maximum number of search results"
          }
        },
        required: ["query", "maxResults"]
      }
    }
  }
];

// 6. Store conversation history
const messages = [
  {
    role: "system",
    content: `
      You are a helpful AI research assistant.

      Answer user questions clearly.

      Use the search_web tool whenever the user asks
      about current, latest, or real-time information.

      After receiving search results, summarize them
      in your own words.

      Include relevant source URLs in your answer.
    `
  }
];

// 7. Handle LLM + tool calling
async function chat(userInput) {
  messages.push({
    role: "user",
    content: userInput
  });

  try {
    while (true) {
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: messages,
        tools: tools,
        tool_choice: "auto",
        temperature: 0.3,
        max_tokens: 1500
      });

      const assistantMessage = completion.choices[0].message;

      // Save assistant response
      messages.push(assistantMessage);

      // If LLM does not request a tool
      if (!assistantMessage.tool_calls) {
        return assistantMessage.content || "";
      }

      // 8. Execute requested tools in our backend
      for (const toolCall of assistantMessage.tool_calls) {
        const functionName = toolCall.function.name;

        const args = JSON.parse(
          toolCall.function.arguments
        );

        let toolResult;

        if (functionName === "search_web") {
          toolResult = await searchWeb(
            args.query,
            args.maxResults
          );
        } else {
          toolResult = { error: "Unknown tool" };
        }

        // 9. Send tool result back to LLM
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(toolResult)
        });
      }

      // Loop again: LLM reads tool results
      // and generates the final answer.
    }
  } catch (error) {
    console.error("\nError:", error.message);
    return "Something went wrong. Please try again.";
  }
}

// 10. Terminal chat interface
async function main() {
  if (!process.env.GROQ_API_KEY || !process.env.TAVILY_API_KEY) {
    console.log("Please configure both API keys in .env");
    return;
  }

  console.log("AI Research Assistant is ready!");
  console.log("Type 'exit' to quit.\n");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  process.stdout.write("You: ");

  for await (const input of rl) {
    const userInput = input.trim();

    if (userInput.toLowerCase() === "exit") {
      console.log("Goodbye!");
      rl.close();
      return;
    }

    if (!userInput) {
      process.stdout.write("You: ");
      continue;
    }

    const answer = await chat(userInput);

    console.log("\nAI:", answer);
    console.log("\n------------------------------\n");

    process.stdout.write("You: ");
  }
}

main();
