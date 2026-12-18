from fastapi import FastAPI, Request, File, UploadFile, HTTPException
from fastapi.responses import StreamingResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from pydantic import BaseModel
import os
from tempfile import NamedTemporaryFile
from typing import Optional
from pic2textApi import stream_image_to_bedrock
from agent_client import AgentClient, AgentNotConfiguredError, AgentUpstreamError
from claim_service import ClaimRunError, run_claim
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

load_dotenv()

app = FastAPI()

# One client for the app: it holds the cached access token.
agent_client = AgentClient()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _error(status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
    # "detail" keeps the shape FastAPI's own HTTPException uses, which the frontend reads.
    return JSONResponse(
        status_code=status, content={"error": code, "detail": message, "message": message, "details": details or {}}
    )


@app.exception_handler(AgentNotConfiguredError)
async def _not_configured(_: Request, exc: AgentNotConfiguredError):
    return _error(503, "agent_not_configured", str(exc), {"missing": exc.missing})


@app.exception_handler(AgentUpstreamError)
async def _upstream(_: Request, exc: AgentUpstreamError):
    return _error(exc.status_code, "agent_upstream_error", str(exc))


@app.exception_handler(ClaimRunError)
async def _claim_run(_: Request, exc: ClaimRunError):
    return _error(exc.status_code, "claim_run_error", str(exc), exc.details)


@app.get("/")
async def read_root(request: Request):
    return {"message": "Server is running"}


@app.post("/imageDescriptor")
async def analyze_image(
    file: UploadFile = File(...),
    model_id: Optional[str] = os.getenv("BEDROCK_MODEL_SONNET", "arn:aws:bedrock:us-east-1:275662791714:inference-profile/global.anthropic.claude-sonnet-5"),
    prompt: Optional[str] = "What do you see in this image? Give a concise description and focus and what happened to vehicles."
):
    if not file.content_type or not file.content_type.startswith('image/'):
        raise HTTPException(status_code=400, detail="File must be an image")
    
    # Save the uploaded file to a temporary location
    with NamedTemporaryFile(delete=False, suffix=os.path.splitext(file.filename)[1]) as temp_file:
        temp_file_path = temp_file.name
        content = await file.read()
        temp_file.write(content)
    
    try:
        # Stream the description back; the browser keeps it and sends it to /runAgent.
        def describe_image():
            try:
                for chunk in stream_image_to_bedrock(temp_file_path, model_id):
                    yield chunk
                
            finally:
                # Clean up the temporary file
                if os.path.exists(temp_file_path):
                    os.unlink(temp_file_path)
        
        # Return a streaming response
        return StreamingResponse(
            describe_image(),
            media_type="text/plain"
        )
    
    except Exception as e:
        # Make sure to clean up if an exception occurs
        if os.path.exists(temp_file_path):
            os.unlink(temp_file_path)
        raise HTTPException(status_code=500, detail=f"Error processing image: {str(e)}")
    
class RunAgentRequest(BaseModel):
    imageDescription: str
    imageFilename: str
    policyId: Optional[str] = None  # defaults to DEFAULT_POLICY_ID (POL-2001)


@app.post("/runAgent")
async def run_agent(body: RunAgentRequest):
    """Run the hosted claims agent on the description of the uploaded photo."""
    logger.info("Running claims agent for %s (%s)", body.policyId or "default policy", body.imageFilename)
    return await run_claim(agent_client, body.policyId, body.imageFilename, body.imageDescription)
