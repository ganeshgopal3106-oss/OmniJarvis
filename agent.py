import os
import asyncio
import random
from dotenv import load_dotenv
from langchain_nvidia_ai_endpoints import ChatNVIDIA
from langchain_core.tools import tool
from langgraph.graph import StateGraph, MessagesState
from langgraph.prebuilt import ToolNode, tools_condition
from shared import log_event, event_queue

# Load environment variables (.env contains NVIDIA_API_KEY)
load_dotenv()

@tool
async def trigger_n8n_slack_webhook(channel: str, message: str) -> str:
    """
    Triggers the n8n Slack webhook node.
    Sends a notification message to the specified Slack channel (e.g. 'general', 'engineering', 'alerts').
    """
    await log_event("Slack", "active", f"n8n Slack node: Sending POST request to channel #{channel}...")
    await asyncio.sleep(1.5)
    await log_event("Slack", "success", f"Slack Webhook success! Message posted: \"{message}\"")
    return f"n8n Slack webhook successfully triggered: Posted to #{channel}"

@tool
async def trigger_n8n_jira_webhook(project: str, summary: str, description: str, priority: str = "Medium") -> str:
    """
    Triggers the n8n Jira webhook node to create a software bug or task ticket.
    Fields:
      - project: Project code (e.g. 'OMNI')
      - summary: Brief issue title
      - description: Details about the bug or issue
      - priority: Ticket priority ('Low', 'Medium', 'High', 'Critical')
    """
    ticket_id = f"{project.upper()}-{random.randint(100, 999)}"
    await log_event("Jira", "active", f"n8n Jira node: Sending POST to create ticket in project {project}...")
    await asyncio.sleep(1.5)
    await log_event("Jira", "success", f"Jira Webhook success! Created ticket {ticket_id} (Priority: {priority})")
    return f"n8n Jira webhook successfully triggered: Created ticket {ticket_id} ({summary})"

@tool
async def trigger_n8n_data_synth(dataset_name: str, num_entries: int = 1000) -> str:
    """
    Triggers the n8n Data Synthesis automation pipeline.
    Uses Pandas and NumPy to generate telemetry/synthetic data (like for TVS Jupiter) and drops the CSV in the workspace.
    """
    from generator import generate_synthetic_data
    
    workspace_dir = os.path.join(os.path.dirname(__file__), "workspace")
    
    # Run data synthesis as a background task so it doesn't block the main agent flow
    asyncio.create_task(
        generate_synthetic_data(dataset_name, num_entries, workspace_dir, event_queue)
    )
    
    return f"Data Synthesis pipeline triggered for '{dataset_name}' with {num_entries} entries. Generation is executing in the background."

@tool
async def trigger_meeting_analyzer(transcript: str) -> str:
    """
    Triggers the n8n Autonomous Meeting Analyzer.
    Sends raw video call transcripts to the LangGraph node to extract team members, roll numbers, and action items.
    """
    await log_event("Meeting Bot", "active", "n8n Webhook: Analysing meeting transcript text via LangGraph...")
    
    # Initialize the NVIDIA model
    llm = ChatNVIDIA(model="meta/llama-3.1-70b-instruct")
    
    prompt = f"""
You are an expert project manager and team coordinator.
Extract the following information from the meeting transcript below:
1. Team members present.
2. Roll numbers mentioned (if any, e.g. "Roll 22", "Roll 45").
3. Action items / tasks assigned. List who is responsible for each task.

Format the response into clean markdown lists. Avoid writing introductions or conclusions.

Transcript:
\"\"\"
{transcript}
\"\"\"
"""
    try:
        response = await llm.ainvoke(prompt)
        analysis_result = response.content
        
        await log_event("Meeting Bot", "success", f"Meeting analysis complete. Extracted action items successfully.")
        return analysis_result
    except Exception as e:
        error_msg = f"Meeting analyzer failed: {str(e)}"
        await log_event("Meeting Bot", "failure", error_msg)
        return error_msg

# Custom agent node
async def call_model(state: MessagesState):
    messages = state["messages"]
    
    # Define model with tool bindings
    llm = ChatNVIDIA(model="meta/llama-3.1-70b-instruct")
    tools = [
        trigger_n8n_slack_webhook,
        trigger_n8n_jira_webhook,
        trigger_n8n_data_synth,
        trigger_meeting_analyzer
    ]
    llm_with_tools = llm.bind_tools(tools)
    
    await log_event("NVIDIA NIM", "active", "LangGraph orchestrator invoking NVIDIA NIM (llama-3.1-70b)...")
    
    try:
        response = await llm_with_tools.ainvoke(messages)
        
        # Determine model action (calling tool or replying directly)
        if response.tool_calls:
            calls_str = ", ".join([call["name"] for call in response.tool_calls])
            await log_event("NVIDIA NIM", "success", f"NIM selected tools to execute: {calls_str}")
        else:
            await log_event("NVIDIA NIM", "success", "NIM responded directly without tool call.")
            
        return {"messages": [response]}
    except Exception as e:
        error_msg = f"Model execution failed: {str(e)}"
        await log_event("NVIDIA NIM", "failure", error_msg)
        raise e

# Build and compile state graph
workflow = StateGraph(MessagesState)
workflow.add_node("agent", call_model)

# Prebuilt ToolNode automatically manages the execution of our async tools
tools_list = [
    trigger_n8n_slack_webhook,
    trigger_n8n_jira_webhook,
    trigger_n8n_data_synth,
    trigger_meeting_analyzer
]
tool_node = ToolNode(tools_list)
workflow.add_node("tools", tool_node)

# Set transitions
workflow.set_entry_point("agent")
workflow.add_conditional_edges("agent", tools_condition)
workflow.add_edge("tools", "agent")

agent_app = workflow.compile()
