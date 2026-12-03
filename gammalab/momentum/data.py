"""AQA shim for the lab's momentum.data.headers (gammalab: a copy of the lab's gamma code run by AQA's gamma workflow).
The lab reads ~/.config/alpaca/paper.env; here the keys come from the environment, set by gammalab/run.py from the app's own keys
(rpc get_app_client_keys: AQA's Algo Trader Plus key). Never printed."""
import os


def headers():
    return {'APCA-API-KEY-ID': os.environ['APCA_DATA_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_DATA_SECRET_KEY']}
